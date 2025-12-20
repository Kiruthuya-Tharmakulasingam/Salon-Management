import nodemailer from "nodemailer";
import dotenv from "dotenv";
dotenv.config();

async function sendTestEmail() {
  console.log("Testing email configuration...");
  console.log(`User: ${process.env.EMAIL_USER}`);
  console.log(`Host: ${process.env.SMTP_HOST}`);
  console.log(`Port: ${process.env.SMTP_PORT}`);

  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: process.env.SMTP_PORT,
    secure: false,
    auth: {
      user: process.env.EMAIL_USER,
      pass: process.env.EMAIL_PASS,
    },
    tls: {
      rejectUnauthorized: false,
    },
  });

  try {
    await transporter.verify();
    console.log("✅ SMTP Connection Verified Successfully!");
  } catch (error) {
    console.error("❌ SMTP Connection Failed:", error.message);
    process.exit(1);
  }

  try {
    const info = await transporter.sendMail({
      from: process.env.EMAIL_USER,
      to: process.env.EMAIL_USER, // Send to self
      subject: "Test Email from BlendzHub Debugger",
      text: "If you see this, your email configuration is working correctly!",
    });
    console.log("✅ Test Email Sent Successfully!");
    console.log("Message ID:", info.messageId);
  } catch (error) {
    console.error("❌ Failed to send email:", error.message);
    process.exit(1);
  }
}

sendTestEmail();
