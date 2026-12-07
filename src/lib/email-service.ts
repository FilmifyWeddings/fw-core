import nodemailer from 'nodemailer';

interface SendPasswordResetEmailParams {
  toEmail: string;
  recipientName?: string;
  resetUrl: string;
  otp?: string;
  expiresInMinutes?: number;
}

interface SendWelcomeEmailParams {
  toEmail: string;
  name: string;
  businessName?: string;
  workspaceUrl?: string;
}

interface SendEmailOtpParams {
  toEmail: string;
  recipientName?: string;
  otp: string;
  expiresInMinutes?: number;
}

/**
 * Creates a configured Nodemailer transporter with tight timeouts for high responsiveness
 */
function createTransporter(port: number, secure: boolean) {
  const host = process.env.SMTP_HOST || 'smtp.hostinger.com';
  const user = process.env.SMTP_USER || process.env.EMAIL_USER || 'support@studiocore.in';
  const pass = process.env.SMTP_PASS || process.env.EMAIL_PASSWORD || 'Sushant@102310#';

  return nodemailer.createTransport({
    host,
    port,
    secure,
    auth: {
      user,
      pass,
    },
    tls: {
      rejectUnauthorized: false,
    },
    connectionTimeout: 6000,
    greetingTimeout: 6000,
    socketTimeout: 10000,
  });
}

function parseCleanFrom(rawFrom?: string): { name: string; address: string } {
  const fallback = { name: 'StudioCore', address: 'support@studiocore.in' };
  if (!rawFrom) return fallback;
  const cleaned = rawFrom.replace(/\\/g, '').replace(/["']/g, '').trim();
  const match = cleaned.match(/^(.*?)\s*<([^>]+)>$/);
  if (match) {
    const name = match[1].trim() || 'StudioCore';
    const address = match[2].trim() || 'support@studiocore.in';
    return { name, address };
  }
  if (cleaned.includes('@')) {
    return { name: 'StudioCore', address: cleaned };
  }
  return fallback;
}

/**
 * Dispatches email using a resilient multi-provider cascade:
 * 1. Resend REST API (HTTPS Port 443 - zero blockages)
 * 2. Brevo REST API (HTTPS Port 443)
 * 3. Gmail / Google Workspace SMTP (Port 465 SSL)
 * 4. Hostinger SMTP (Port 465 SSL -> Port 587 STARTTLS)
 */
async function sendMailWithFallback(mailOptions: {
  from?: string;
  to: string;
  subject: string;
  text: string;
  html: string;
}) {
  const cleanFromObj = parseCleanFrom(mailOptions.from);
  const cleanFromHeader = `${cleanFromObj.name} <${cleanFromObj.address}>`;
  let lastError = 'All email providers failed or sender address rejected by mail server.';

  // ── Provider 1: Resend HTTP API (Port 443, with 429/5xx backoff retry) ──
  const resendApiKey = process.env.RESEND_API_KEY;
  if (resendApiKey) {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${resendApiKey.trim()}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: cleanFromHeader,
            to: [mailOptions.to],
            subject: mailOptions.subject,
            text: mailOptions.text,
            html: mailOptions.html,
          }),
        });

        const resData = await res.json().catch(() => ({}));
        if (res.ok && resData.id) {
          console.log(`[Resend API Success] Email ID: ${resData.id} delivered to ${mailOptions.to}`);
          return { success: true, messageId: resData.id, provider: 'resend' };
        }
        lastError = resData?.message || `Resend HTTP ${res.status}`;
        console.warn('[Resend API Notice]:', res.status, resData);
        if ((res.status === 429 || res.status >= 500) && attempt < 2) {
          await new Promise((r) => setTimeout(r, 900 * (attempt + 1)));
          continue;
        }
        break;
      } catch (resendErr: any) {
        lastError = resendErr?.message || 'Resend network error';
        console.warn('[Resend API Dispatch Error]:', lastError);
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, 900 * (attempt + 1)));
          continue;
        }
      }
    }
  }

  // ── Provider 2: Brevo HTTP API (Port 443) ──
  const brevoApiKey = process.env.BREVO_API_KEY;
  if (brevoApiKey) {
    try {
      const fromEmail = process.env.BREVO_FROM_EMAIL || 'support@studiocore.in';
      const fromName = process.env.BREVO_FROM_NAME || 'StudioCore';
      const res = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': brevoApiKey.trim(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          sender: { name: fromName, email: fromEmail },
          to: [{ email: mailOptions.to }],
          subject: mailOptions.subject,
          textContent: mailOptions.text,
          htmlContent: mailOptions.html,
        }),
      });

      const brevoData = await res.json().catch(() => ({}));
      if (res.ok && brevoData.messageId) {
        console.log(`[Brevo API Success] MessageID: ${brevoData.messageId}`);
        return { success: true, messageId: brevoData.messageId, provider: 'brevo' };
      }
      if (brevoData?.message) lastError = brevoData.message;
    } catch (brevoErr: any) {
      lastError = brevoErr?.message || lastError;
      console.warn('[Brevo API Dispatch Error]:', brevoErr?.message);
    }
  }

  // ── Provider 3: Gmail / Google Workspace SMTP (Port 465 SSL) ──
  const gmailPass = process.env.GMAIL_APP_PASSWORD || process.env.GOOGLE_SMTP_PASS;
  const gmailUser = process.env.GMAIL_USER || process.env.GOOGLE_SMTP_USER;
  if (gmailPass && gmailUser) {
    try {
      const transporter = nodemailer.createTransport({
        host: 'smtp.gmail.com',
        port: 465,
        secure: true,
        auth: { user: gmailUser, pass: gmailPass },
        tls: { rejectUnauthorized: false },
        connectionTimeout: 8000,
      });

      const info = await transporter.sendMail({
        from: cleanFromObj,
        to: mailOptions.to,
        subject: mailOptions.subject,
        text: mailOptions.text,
        html: mailOptions.html,
      });
      console.log(`[Gmail SMTP Success] MessageID: ${info.messageId}`);
      return { success: true, messageId: info.messageId, provider: 'gmail' };
    } catch (gmailErr: any) {
      lastError = gmailErr?.message || lastError;
      console.warn('[Gmail SMTP Dispatch Notice]:', gmailErr?.message);
    }
  }

  // ── Provider 4: Hostinger SMTP (Port 465 SSL -> Port 587 STARTTLS, with transient retry) ──
  const defaultPort = parseInt(process.env.SMTP_PORT || '465', 10);
  const smtpPorts = [defaultPort, defaultPort === 465 ? 587 : 465];
  for (const port of smtpPorts) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const transporter = createTransporter(port, port === 465);
        const info = await transporter.sendMail({
          ...mailOptions,
          from: cleanFromObj,
        });
        console.log(`[Hostinger SMTP Port ${port} Success] MessageID: ${info.messageId}`);
        return { success: true, messageId: info.messageId, provider: 'hostinger' };
      } catch (smtpErr: any) {
        lastError = smtpErr?.message || lastError;
        console.warn(`[Hostinger SMTP Port ${port} Notice (attempt ${attempt + 1})]: ${lastError}`);
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 1200));
        }
      }
    }
  }

  return { success: false, error: lastError };
}

/**
 * Sends a 6-digit verification code (OTP) for account registration or verification
 */
export async function sendEmailOtp({
  toEmail,
  recipientName = 'Creator',
  otp,
  expiresInMinutes = 10,
}: SendEmailOtpParams) {
  const defaultAppUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://studiocore.in';
  const logoUrl = `${defaultAppUrl.replace(/\/$/, '')}/images/auth/sc-orange-logo.png`;
  const rawFrom = process.env.RESEND_FROM || process.env.SMTP_FROM || 'StudioCore <support@studiocore.in>';
  const fromAddress = rawFrom.replace(/^["']|["']$/g, '').trim();

  const htmlContent = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Your StudioCore Verification Code</title>
  <style>
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      background-color: #F6EFEB;
      margin: 0;
      padding: 0;
      color: #18181b;
      -webkit-font-smoothing: antialiased;
    }
    .wrapper {
      max-width: 560px;
      margin: 30px auto;
      background: #ffffff;
      border-radius: 24px;
      overflow: hidden;
      box-shadow: 0 12px 36px rgba(243, 111, 33, 0.08);
      border: 1px solid #EAE0D8;
    }
    .header {
      background: #18181b;
      padding: 36px 32px;
      text-align: center;
    }
    .content {
      padding: 40px 36px;
    }
    .badge {
      display: inline-block;
      background: #FFF2E8;
      color: #F36F21;
      font-size: 11px;
      font-weight: 800;
      letter-spacing: 1.5px;
      text-transform: uppercase;
      padding: 6px 14px;
      border-radius: 50px;
      border: 1px solid #FFD9BD;
      margin-bottom: 16px;
    }
    h1 {
      font-size: 26px;
      font-weight: 900;
      color: #18181b;
      margin: 0 0 14px 0;
      line-height: 1.25;
      letter-spacing: -0.5px;
    }
    p {
      font-size: 14px;
      line-height: 1.65;
      color: #52525b;
      margin: 0 0 18px 0;
    }
    .otp-container {
      text-align: center;
      margin: 32px 0;
    }
    .otp-code {
      display: inline-block;
      font-size: 38px;
      font-weight: 900;
      letter-spacing: 10px;
      color: #F36F21;
      background: #FFF7F2;
      border: 2px dashed #F36F21;
      padding: 16px 32px;
      border-radius: 18px;
      box-shadow: 0 4px 16px rgba(243, 111, 33, 0.12);
      font-family: 'Courier New', Courier, monospace;
    }
    .notice-box {
      background: #FAF6F3;
      border: 1px solid #EAE0D8;
      border-radius: 14px;
      padding: 16px 20px;
      margin: 24px 0;
    }
    .notice-box p {
      margin: 0;
      color: #c2410c;
      font-size: 13px;
      font-weight: 600;
    }
    .footer {
      background: #FAF6F3;
      border-top: 1px solid #EAE0D8;
      padding: 24px 36px;
      text-align: center;
      font-size: 11px;
      color: #a1a1aa;
    }
  </style>
</head>
<body>
  <div class="wrapper">
    <div class="header">
      <table align="center" border="0" cellpadding="0" cellspacing="0" style="margin: 0 auto;">
        <tr>
          <td align="center" style="padding-bottom: 8px;">
            <img src="${logoUrl}" alt="StudioCore Logo" width="56" height="32" style="display: block; border: 0;" />
          </td>
        </tr>
        <tr>
          <td align="center">
            <span style="font-size: 24px; font-weight: 900; color: #ffffff; letter-spacing: -0.5px;">Studio<span style="color: #F36F21;">Core</span></span>
          </td>
        </tr>
        <tr>
          <td align="center">
            <span style="font-size: 11px; font-weight: 600; color: #a1a1aa; letter-spacing: 1px; text-transform: uppercase;">Focus on Art, We Manage</span>
          </td>
        </tr>
      </table>
    </div>
    <div class="content">
      <div class="badge">🛡️ Email Verification</div>
      <h1>Verify Your Email Address</h1>
      <p>Hello <strong>${recipientName}</strong>,</p>
      <p>Thank you for choosing StudioCore! Use the verification code below to complete your registration for <strong>${toEmail}</strong>:</p>
      
      <div class="otp-container">
        <div class="otp-code">${otp}</div>
      </div>

      <div class="notice-box">
        <p>⏱️ This code will expire in <strong>${expiresInMinutes} minutes</strong>. Please do not share this code with anyone.</p>
      </div>

      <p style="font-size: 12px; color: #71717a; text-align: center; margin-top: 24px;">
        If you did not request this verification code, you can safely disregard this email.
      </p>
    </div>
    <div class="footer">
      <p style="margin: 0 0 6px 0;">StudioCore Security · Focus on Art, We Manage</p>
      <p style="margin: 0;">Support: support@studiocore.in</p>
    </div>
  </div>
</body>
</html>
  `.trim();

  const textContent = `
Your StudioCore Verification Code: ${otp}

Hello ${recipientName},

Use this 6-digit code to complete your StudioCore account verification:
${otp}

This code expires in ${expiresInMinutes} minutes.

StudioCore Security
support@studiocore.in
  `.trim();

  return sendMailWithFallback({
    from: fromAddress,
    to: toEmail,
    subject: `${otp} is your StudioCore Verification Code`,
    text: textContent,
    html: htmlContent,
  });
}

/**
 * Sends a high-end luxury Welcome / Congratulations Email upon registration
 */
export async function sendWelcomeEmail({
  toEmail,
  name,
  businessName,
  workspaceUrl,
}: SendWelcomeEmailParams) {
  const defaultAppUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://studiocore.in';
  const targetUrl = workspaceUrl || `${defaultAppUrl.replace(/\/$/, '')}/workspace`;
  const logoUrl = `${defaultAppUrl.replace(/\/$/, '')}/images/auth/sc-orange-logo.png`;
  const fromAddress = process.env.SMTP_FROM || `"StudioCore Support" <support@studiocore.in>`;
  const studioTitle = businessName || `${name}'s Studio`;

  const htmlContent = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Welcome to StudioCore</title>
  <style>
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      background-color: #F6EFEB;
      margin: 0;
      padding: 0;
      color: #18181b;
      -webkit-font-smoothing: antialiased;
    }
    .wrapper {
      max-width: 580px;
      margin: 30px auto;
      background: #ffffff;
      border-radius: 24px;
      overflow: hidden;
      box-shadow: 0 12px 36px rgba(243, 111, 33, 0.08);
      border: 1px solid #EAE0D8;
    }
    .header {
      background: #18181b;
      padding: 36px 32px;
      text-align: center;
    }
    .content {
      padding: 40px 36px;
    }
    .badge {
      display: inline-block;
      background: #FFF2E8;
      color: #F36F21;
      font-size: 11px;
      font-weight: 800;
      letter-spacing: 1.5px;
      text-transform: uppercase;
      padding: 6px 14px;
      border-radius: 50px;
      border: 1px solid #FFD9BD;
      margin-bottom: 16px;
    }
    h1 {
      font-size: 26px;
      font-weight: 900;
      color: #18181b;
      margin: 0 0 16px 0;
      line-height: 1.25;
      letter-spacing: -0.5px;
    }
    p {
      font-size: 14px;
      line-height: 1.65;
      color: #52525b;
      margin: 0 0 18px 0;
    }
    .highlight-card {
      background: #FAF6F3;
      border: 1px solid #EAE0D8;
      border-radius: 18px;
      padding: 22px;
      margin: 28px 0;
    }
    .button-container {
      text-align: center;
      margin: 32px 0 24px 0;
    }
    .cta-btn-3d {
      display: inline-block;
      background: linear-gradient(135deg, #F36F21 0%, #FF8A3D 100%);
      color: #ffffff !important;
      text-decoration: none;
      font-size: 15px;
      font-weight: 800;
      padding: 16px 40px;
      border-radius: 14px;
      letter-spacing: 0.5px;
      box-shadow: 0 8px 24px rgba(243, 111, 33, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.4);
      border-bottom: 3px solid #d45610;
      text-transform: uppercase;
    }
    .footer {
      background: #FAF6F3;
      border-top: 1px solid #EAE0D8;
      padding: 24px 36px;
      text-align: center;
      font-size: 11px;
      color: #a1a1aa;
    }
  </style>
</head>
<body>
  <div class="wrapper">
    <div class="header">
      <table align="center" border="0" cellpadding="0" cellspacing="0" style="margin: 0 auto;">
        <tr>
          <td align="center" style="padding-bottom: 8px;">
            <img src="${logoUrl}" alt="StudioCore Logo" width="56" height="32" style="display: block; border: 0;" />
          </td>
        </tr>
        <tr>
          <td align="center">
            <span style="font-size: 24px; font-weight: 900; color: #ffffff; letter-spacing: -0.5px;">Studio<span style="color: #F36F21;">Core</span></span>
          </td>
        </tr>
        <tr>
          <td align="center">
            <span style="font-size: 11px; font-weight: 600; color: #a1a1aa; letter-spacing: 1px; text-transform: uppercase;">Focus on Art, We Manage</span>
          </td>
        </tr>
      </table>
    </div>
    <div class="content">
      <div class="badge">🎉 Account Ready</div>
      <h1>Welcome to StudioCore, ${name}!</h1>
      <p>Congratulations! Your studio workspace for <strong>${studioTitle}</strong> has been successfully initialized.</p>
      
      <div class="highlight-card">
        <div style="margin-bottom: 12px;">
          <strong style="color: #18181b; font-size: 14px;">What you can do right now:</strong>
        </div>
        <p style="margin: 6px 0; font-size: 13px; color: #3f3f46;">📸 <strong>Capture & Leads:</strong> Connect Meta Ads, Google Sheets, or import inquiries in 1-click.</p>
        <p style="margin: 6px 0; font-size: 13px; color: #3f3f46;">📄 <strong>Pro Quotation Builder:</strong> Design luxury interactive proposals with direct WhatsApp delivery.</p>
        <p style="margin: 6px 0; font-size: 13px; color: #3f3f46;">⚡ <strong>Automated Workflows:</strong> Dispatch automated follow-ups, contracts, and team attendance.</p>
      </div>

      <div class="button-container">
        <a href="${targetUrl}" target="_blank" class="cta-btn-3d">Launch Workspace →</a>
      </div>

      <p style="font-size: 12px; color: #71717a; text-align: center; margin-top: 24px;">
        Need assistance getting set up? Reply directly to <a href="mailto:support@studiocore.in" style="color: #F36F21; font-weight: bold;">support@studiocore.in</a>.
      </p>
    </div>
    <div class="footer">
      <p style="margin: 0 0 6px 0;">StudioCore · Capture · Manage · Deliver · Grow</p>
      <p style="margin: 0;">&copy; ${new Date().getFullYear()} StudioCore. All rights reserved.</p>
    </div>
  </div>
</body>
</html>
  `.trim();

  const textContent = `
Welcome to StudioCore, ${name}!

Congratulations! Your studio workspace for "${studioTitle}" is now live.

Access your dashboard here:
${targetUrl}

Capture · Manage · Deliver · Grow
StudioCore Support (support@studiocore.in)
  `.trim();

  return sendMailWithFallback({
    from: fromAddress,
    to: toEmail,
    subject: `Welcome to StudioCore, ${name}! 🎉 Your Account is Ready`,
    text: textContent,
    html: htmlContent,
  });
}

/**
 * Sends official StudioCore Password Reset Email matching Photo 2 design exactly
 */
export async function sendPasswordResetEmail({
  toEmail,
  recipientName = 'Creator',
  resetUrl,
  expiresInMinutes = 15,
}: SendPasswordResetEmailParams) {
  const fromAddress = 'StudioCore <support@studiocore.in>';

  const htmlContent = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Reset Your Password</title>
  <style>
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      background-color: #F6EFEB;
      margin: 0;
      padding: 0;
      color: #18181b;
      -webkit-font-smoothing: antialiased;
    }
    .wrapper {
      max-width: 520px;
      margin: 32px auto;
      background: #ffffff;
      border-radius: 24px;
      overflow: hidden;
      box-shadow: 0 10px 30px rgba(0, 0, 0, 0.06);
      border: 1px solid #EAE0D8;
    }
    .header {
      background: #18181b;
      padding: 34px 28px 28px 28px;
      text-align: center;
    }
    .content {
      padding: 36px 36px 28px 36px;
    }
    h1 {
      font-size: 24px;
      font-weight: 800;
      color: #18181b;
      margin: 0 0 18px 0;
      line-height: 1.25;
      letter-spacing: -0.4px;
    }
    p {
      font-size: 14px;
      line-height: 1.6;
      color: #3f3f46;
      margin: 0 0 16px 0;
    }
    .button-container {
      text-align: center;
      margin: 28px 0 24px 0;
    }
    .cta-btn {
      display: inline-block;
      background: linear-gradient(135deg, #F36F21 0%, #FF8A3D 100%);
      color: #ffffff !important;
      text-decoration: none;
      font-size: 14px;
      font-weight: 800;
      padding: 15px 36px;
      border-radius: 12px;
      letter-spacing: 0.5px;
      text-transform: uppercase;
      box-shadow: 0 6px 18px rgba(243, 111, 33, 0.35);
    }
    .notice-box {
      background: #FFF8F5;
      border: 1px solid #FFD9BD;
      border-radius: 12px;
      padding: 14px 18px;
      margin: 24px 0 8px 0;
      text-align: center;
    }
    .notice-box p {
      margin: 0;
      color: #c2410c;
      font-size: 12.5px;
      font-weight: 600;
      line-height: 1.5;
    }
    .footer {
      background: #FAF6F3;
      border-top: 1px solid #EAE0D8;
      padding: 20px 32px;
      text-align: center;
      font-size: 11px;
      color: #71717a;
    }
    .footer a {
      color: #F36F21;
      text-decoration: none;
      font-weight: 600;
    }
  </style>
</head>
<body>
  <div class="wrapper">
    <!-- Header matching Photo 2 -->
    <div class="header">
      <table align="center" border="0" cellpadding="0" cellspacing="0" style="margin: 0 auto;">
        <tr>
          <td align="center" style="padding-bottom: 10px;">
            <div style="width: 50px; height: 50px; background: linear-gradient(135deg, #F36F21 0%, #D9530F 100%); border-radius: 15px; border: 1px solid rgba(255, 255, 255, 0.25); text-align: center; line-height: 50px; margin: 0 auto;">
              <span style="font-size: 21px; font-weight: 900; color: #ffffff; font-family: serif; letter-spacing: 1px;">SC</span>
            </div>
          </td>
        </tr>
        <tr>
          <td align="center" style="padding-bottom: 3px;">
            <span style="font-size: 23px; font-weight: 900; color: #ffffff; letter-spacing: -0.5px;">Studio<span style="color: #F36F21;">Core</span></span>
          </td>
        </tr>
        <tr>
          <td align="center">
            <span style="font-size: 10px; font-weight: 700; color: #a1a1aa; letter-spacing: 1.5px; text-transform: uppercase;">FOCUS ON ART, WE MANAGE</span>
          </td>
        </tr>
      </table>
    </div>

    <!-- Content matching Photo 2 -->
    <div class="content">
      <h1>Reset Your Password</h1>
      <p>Hello,</p>
      <p>We received a request to reset your StudioCore account password. Click the button below to choose a new password:</p>

      <div class="button-container">
        <a href="${resetUrl}" target="_blank" class="cta-btn">RESET MY PASSWORD →</a>
      </div>

      <div class="notice-box">
        <p>⏱ This password reset link is valid for 15 minutes. If you did not make this request, you can safely ignore this email.</p>
      </div>
    </div>

    <!-- Footer matching Photo 2 -->
    <div class="footer">
      <p style="margin: 0 0 4px 0; color: #71717a;">StudioCore Security · Focus on Art, We Manage</p>
      <p style="margin: 0; color: #71717a;">Support: <a href="mailto:support@studiocore.in">support@studiocore.in</a></p>
    </div>
  </div>
</body>
</html>
  `.trim();

  const textContent = `
Hello,

We received a request to reset your StudioCore account password.
Click the link below to set your new password (valid for ${expiresInMinutes} minutes):

${resetUrl}

If you did not request this, you can safely ignore this email.

StudioCore Security · Focus on Art, We Manage
Support: support@studiocore.in
  `.trim();

  return sendMailWithFallback({
    from: fromAddress,
    to: toEmail,
    subject: 'Reset Your StudioCore Password',
    text: textContent,
    html: htmlContent,
  });
}

export interface SendGuestGalleryPublishedEmailParams {
  toEmail: string;
  guestName: string;
  eventTitle: string;
  gallerySlug: string;
  matchedCount?: number;
  portalUrl: string;
  studioName?: string;
  studioLogoUrl?: string;
  studioPhone?: string;
}

/**
 * Dispatches luxury branded guest email notification when a gallery event is published
 */
export async function sendGuestGalleryPublishedEmail({
  toEmail,
  guestName,
  eventTitle,
  gallerySlug,
  matchedCount = 0,
  portalUrl,
  studioName = 'StudioCore',
  studioLogoUrl,
  studioPhone,
}: SendGuestGalleryPublishedEmailParams) {
  const brandName = studioName?.trim() || 'StudioCore';
  const defaultFrom = process.env.RESEND_FROM || process.env.SMTP_FROM || 'support@studiocore.in';
  const fromEmail = defaultFrom.includes('<')
    ? (defaultFrom.match(/<([^>]+)>/)?.[1] || 'support@studiocore.in')
    : defaultFrom.trim();
  const fromAddress = `"${brandName} via StudioCore" <${fromEmail}>`;

  const htmlContent = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Your Photos from ${eventTitle} are Ready!</title>
  <style>
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      background-color: #FAF9F5;
      margin: 0;
      padding: 0;
      color: #1c1917;
      -webkit-font-smoothing: antialiased;
    }
    .wrapper {
      max-width: 580px;
      margin: 32px auto;
      background: #ffffff;
      border-radius: 28px;
      overflow: hidden;
      box-shadow: 0 12px 36px rgba(0, 0, 0, 0.05);
      border: 1px solid #E7E2D8;
    }
    .header {
      background: #18181b;
      padding: 36px 32px;
      text-align: center;
      border-bottom: 2px solid #D97706;
    }
    .studio-logo {
      max-height: 52px;
      max-width: 200px;
      margin: 0 auto 12px auto;
      display: block;
      border-radius: 8px;
    }
    .content {
      padding: 36px 32px;
    }
    .badge {
      display: inline-block;
      background: #FEF3C7;
      color: #92400E;
      font-size: 11px;
      font-weight: 800;
      letter-spacing: 1.5px;
      text-transform: uppercase;
      padding: 6px 16px;
      border-radius: 50px;
      border: 1px solid #FDE68A;
      margin-bottom: 16px;
    }
    .event-card {
      background: #FAF9F5;
      border: 1px solid #E7E2D8;
      border-radius: 18px;
      padding: 16px 20px;
      margin-bottom: 24px;
      text-align: center;
    }
    .event-tag {
      font-size: 10px;
      font-weight: 800;
      color: #D97706;
      text-transform: uppercase;
      letter-spacing: 1.5px;
    }
    .event-name {
      font-size: 19px;
      font-weight: 900;
      color: #18181b;
      margin: 4px 0 0 0;
      letter-spacing: -0.3px;
    }
    h1 {
      font-size: 24px;
      font-weight: 900;
      color: #1c1917;
      margin: 0 0 12px 0;
      line-height: 1.3;
      letter-spacing: -0.5px;
    }
    p {
      font-size: 14px;
      line-height: 1.65;
      color: #57534e;
      margin: 0 0 18px 0;
    }
    .stats-card {
      background: #FFFBEB;
      border: 1px solid #FDE68A;
      border-radius: 20px;
      padding: 24px;
      text-align: center;
      margin: 24px 0;
    }
    .stats-number {
      font-size: 40px;
      font-weight: 900;
      color: #D97706;
      line-height: 1;
      margin-bottom: 6px;
    }
    .stats-label {
      font-size: 12px;
      font-weight: 800;
      color: #92400E;
      text-transform: uppercase;
      letter-spacing: 1px;
    }
    .button-container {
      text-align: center;
      margin: 32px 0;
    }
    .cta-btn {
      display: inline-block;
      background: linear-gradient(135deg, #D97706 0%, #B45309 100%);
      color: #ffffff !important;
      text-decoration: none;
      font-size: 15px;
      font-weight: 800;
      padding: 16px 42px;
      border-radius: 50px;
      letter-spacing: 0.5px;
      box-shadow: 0 8px 24px rgba(217, 119, 6, 0.35);
      text-transform: uppercase;
    }
    .features-list {
      margin: 24px 0;
      padding: 0;
      list-style: none;
    }
    .features-list li {
      font-size: 13px;
      color: #57534e;
      margin-bottom: 10px;
      padding-left: 24px;
      position: relative;
    }
    .features-list li:before {
      content: '✦';
      position: absolute;
      left: 0;
      color: #D97706;
      font-weight: bold;
    }
    .footer {
      background: #FAF9F5;
      border-top: 1px solid #E7E2D8;
      padding: 24px 32px;
      text-align: center;
      font-size: 11px;
      color: #78716c;
      line-height: 1.6;
    }
    .footer strong {
      color: #18181b;
    }
  </style>
</head>
<body>
  <div class="wrapper">
    <!-- Studio Header -->
    <div class="header">
      ${studioLogoUrl ? `<img src="${studioLogoUrl}" alt="${brandName}" class="studio-logo" />` : ''}
      <h2 style="margin: 0; font-size: 21px; font-weight: 900; color: #ffffff; letter-spacing: -0.3px;">
        ${brandName}
      </h2>
      <p style="margin: 5px 0 0 0; font-size: 11px; color: #d4d4d8; letter-spacing: 1.2px; text-transform: uppercase;">
        Official Event Gallery
      </p>
    </div>

    <!-- Main Content -->
    <div class="content">
      <div style="text-align: center;">
        <span class="badge">📸 Photos Live &amp; Ready</span>
      </div>

      <!-- Couple / Event Box -->
      <div class="event-card">
        <div class="event-tag">✨ Celebration Album</div>
        <div class="event-name">${eventTitle}</div>
      </div>

      <h1>Hello ${guestName}, your celebration memories are here!</h1>
      <p>
        <strong>${brandName}</strong> has finalized and published the collection for <strong>${eventTitle}</strong>. 
        Our AI recognition system has matched the moments where you were captured during this beautiful celebration.
      </p>

      <!-- Stats Highlight -->
      <div class="stats-card">
        <div class="stats-number">${matchedCount > 0 ? matchedCount : 'Curated'}</div>
        <div class="stats-label">${matchedCount > 0 ? 'Personal Photos Matched to Your Selfie' : 'Personal Photo Stream Available'}</div>
        <p style="margin: 8px 0 0 0; font-size: 12px; color: #78716c;">
          100% private to you &bull; High resolution downloads enabled
        </p>
      </div>

      <!-- Action Button -->
      <div class="button-container">
        <a href="${portalUrl}" target="_blank" class="cta-btn">
          View &amp; Download My Photos &rarr;
        </a>
      </div>

      <ul class="features-list">
        <li><strong>Original High-Resolution Downloads:</strong> Print-ready photos direct to your phone or computer.</li>
        <li><strong>Browse All Event Photos:</strong> View the complete celebration album across all rituals.</li>
        <li><strong>AI Face Search:</strong> Find photos of your friends and family with one-click selfie recognition.</li>
      </ul>
    </div>

    <!-- Studio & StudioCore Footer -->
    <div class="footer">
      <p style="margin: 0 0 8px 0;">
        Captured with passion by <strong>${brandName}</strong>
        ${studioPhone ? `<br/>Direct Studio Contact: ${studioPhone}` : ''}
      </p>
      <p style="margin: 0; font-size: 10px; color: #a1a1aa;">
        Powered by <strong>StudioCore AI</strong> &bull; Luxury Event Media Platform &bull; All Rights Reserved
      </p>
    </div>
  </div>
</body>
</html>
  `.trim();

  const textContent = `
Hello ${guestName},

Your photos from "${eventTitle}" are now live and ready to view!
Captured by ${brandName}.

${matchedCount > 0 ? `We found ${matchedCount} photos of you.` : 'Your personal photo stream is available.'}

Access and download your photos here:
${portalUrl}

Captured with love by ${brandName}
Powered by StudioCore AI
  `.trim();

  return sendMailWithFallback({
    from: fromAddress,
    to: toEmail,
    subject: `📸 ${guestName}, your photos from ${eventTitle} are ready!`,
    text: textContent,
    html: htmlContent,
  });
}

export interface SendClientSelectionSubmittedEmailParams {
  toEmail: string;
  studioName?: string;
  galleryTitle: string;
  galleryId: string;
  clientName: string;
  clientEmail: string;
  selectedCount: number;
  totalPhotos: number;
  maxLimit?: number | null;
  submittedAt?: string;
}

/**
 * Dispatches luxury notification email to studio owner when client submits photo selection
 */
export async function sendClientSelectionSubmittedEmail({
  toEmail,
  studioName = 'StudioCore',
  galleryTitle,
  galleryId,
  clientName,
  clientEmail,
  selectedCount,
  totalPhotos,
  maxLimit,
  submittedAt,
}: SendClientSelectionSubmittedEmailParams) {
  const brandName = studioName?.trim() || 'StudioCore';
  const defaultFrom = process.env.RESEND_FROM || process.env.SMTP_FROM || 'support@studiocore.in';
  const fromEmail = defaultFrom.includes('<')
    ? (defaultFrom.match(/<([^>]+)>/)?.[1] || 'support@studiocore.in')
    : defaultFrom.trim();
  const fromAddress = `"StudioCore Notifications" <${fromEmail}>`;

  const subDate = submittedAt ? new Date(submittedAt) : new Date();
  const submissionDate = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(subDate); // e.g. "12 November 2026"

  const submissionTime = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(subDate); // e.g. "12:30 PM"

  const selectedDisplay = maxLimit && maxLimit > 0
    ? `${selectedCount} / ${maxLimit} Photos (Limit: ${maxLimit})`
    : `${selectedCount} Photos`;

  const workspaceSelectionUrl = `https://studiocore.in/workspace/gallery/${galleryId}?tab=selection`;

  const htmlContent = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Album Selection Submitted - ${galleryTitle}</title>
  <style>
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      background-color: #FAF9F5;
      margin: 0;
      padding: 0;
      color: #18181b;
      -webkit-font-smoothing: antialiased;
    }
    .wrapper {
      max-width: 580px;
      margin: 32px auto;
      background: #ffffff;
      border-radius: 28px;
      overflow: hidden;
      box-shadow: 0 12px 36px rgba(0, 0, 0, 0.05);
      border: 1px solid #E7E2D8;
    }
    .header {
      background: #18181b;
      padding: 32px 28px;
      text-align: center;
      border-bottom: 2px solid #D97706;
    }
    .header h2 {
      margin: 0;
      color: #ffffff;
      font-size: 22px;
      font-weight: 800;
      letter-spacing: -0.02em;
    }
    .header p {
      margin: 6px 0 0 0;
      color: #FBBF24;
      font-size: 12px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.1em;
    }
    .content {
      padding: 36px 32px;
    }
    .event-card {
      background: #FAF9F5;
      border: 1px solid #E7E2D8;
      border-radius: 20px;
      padding: 24px;
      margin-bottom: 24px;
    }
    .stat-row {
      display: flex;
      justify-content: space-between;
      padding: 10px 0;
      border-bottom: 1px solid #E7E2D8;
      font-size: 13px;
    }
    .stat-row:last-child {
      border-bottom: none;
      padding-bottom: 0;
    }
    .stat-label {
      color: #71717a;
      font-weight: 500;
    }
    .stat-value {
      color: #18181b;
      font-weight: 700;
      text-align: right;
    }
    .btn-container {
      text-align: center;
      margin: 32px 0 16px 0;
    }
    .btn {
      display: inline-block;
      background: linear-gradient(135deg, #D97706 0%, #B45309 100%);
      color: #ffffff !important;
      text-decoration: none;
      font-size: 14px;
      font-weight: 700;
      padding: 14px 36px;
      border-radius: 9999px;
      box-shadow: 0 4px 14px rgba(217, 119, 6, 0.3);
    }
    .footer {
      background: #fafafa;
      padding: 24px 32px;
      text-align: center;
      font-size: 11px;
      color: #71717a;
      border-top: 1px solid #f4f4f5;
    }
  </style>
</head>
<body>
  <div class="wrapper">
    <div class="header">
      <h2>🎉 Client Selection Received!</h2>
      <p>StudioCore Workspace Notification</p>
    </div>
    <div class="content">
      <p style="font-size: 14px; line-height: 1.6; color: #3f3f46; margin-top: 0;">
        Hello <strong>${brandName}</strong> Team,
      </p>
      <p style="font-size: 14px; line-height: 1.6; color: #3f3f46;">
        Your client has finalized and submitted their album photo selection for <strong>${galleryTitle}</strong>.
      </p>

      <div class="event-card">
        <div class="stat-row">
          <span class="stat-label">Card / Event</span>
          <span class="stat-value">${galleryTitle}</span>
        </div>
        <div class="stat-row">
          <span class="stat-label">Client Name</span>
          <span class="stat-value">${clientName}</span>
        </div>
        <div class="stat-row">
          <span class="stat-label">Client Email</span>
          <span class="stat-value">${clientEmail}</span>
        </div>
        <div class="stat-row">
          <span class="stat-label">Selected Photos</span>
          <span class="stat-value" style="color: #D97706; font-size: 15px;">${selectedDisplay}</span>
        </div>
        <div class="stat-row">
          <span class="stat-label">Submission Date</span>
          <span class="stat-value">${submissionDate}</span>
        </div>
        <div class="stat-row">
          <span class="stat-label">Submission Time</span>
          <span class="stat-value">${submissionTime}</span>
        </div>
      </div>

      <div class="btn-container">
        <a href="${workspaceSelectionUrl}" class="btn">
          View Selection in StudioCore &rarr;
        </a>
      </div>

      <p style="font-size: 12px; color: #a1a1aa; text-align: center; margin-top: 24px;">
        Selection is locked on client device. You can unlock it anytime from the Selections tab in your workspace.
      </p>
    </div>
    <div class="footer">
      <p style="margin: 0 0 4px 0;">StudioCore AI &bull; Premium Studio Management Platform</p>
      <p style="margin: 0; color: #a1a1aa;">https://studiocore.in</p>
    </div>
  </div>
</body>
</html>
  `.trim();

  const textContent = `
📸 New Album Selection Received!

Card / Event: ${galleryTitle}
Client Name: ${clientName}
Client Email: ${clientEmail}
Selected Photos: ${selectedDisplay}
Date: ${submissionDate}
Time: ${submissionTime}

🔗 View Selection in StudioCore:
${workspaceSelectionUrl}

StudioCore AI Platform
  `.trim();

  return sendMailWithFallback({
    from: fromAddress,
    to: toEmail,
    subject: `📸 Selection Received: ${clientName} submitted selection for "${galleryTitle}"`,
    text: textContent,
    html: htmlContent,
  });
}

