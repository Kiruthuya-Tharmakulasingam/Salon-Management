import User from "../models/user.js";
import Customer from "../models/customer.js";
import Owner from "../models/owner.js";
import PasswordReset from "../models/passwordReset.js";
import nodemailer from "nodemailer";
import { asyncHandler, AppError } from "../middleware/errorhandler.js";
import { generateToken } from "../utils/generateToken.js";
import { blacklistToken } from "../middleware/auth.js";

const normalizeEmail = (email = "") => email.trim().toLowerCase();
const issueToken = (userId) => {
  try {
    return generateToken(userId);
  } catch (error) {
    if (
      error.code === "JWT_SECRET_MISSING" ||
      error.code === "JWT_SECRET_INVALID"
    ) {
      throw new AppError(
        "Server configuration error: JWT secret is missing.",
        500
      );
    }
    throw error;
  }
};

export const registerCustomer = asyncHandler(async (req, res) => {
  const { name, email, password, contact } = req.body;

  if (!name || !email || !password || !contact) {
    throw new AppError("Name, email, contact, and password are required.", 400);
  }

  const normalizedContact = String(contact).trim();
  if (!normalizedContact) {
    throw new AppError("Contact number is required.", 400);
  }

  const normalizedEmail = normalizeEmail(email);

  const userExists = await User.findOne({ email: normalizedEmail });
  if (userExists) {
    throw new AppError("Email already in use.", 400);
  }

  const user = await User.create({
    name,
    email: normalizedEmail,
    password,
    role: "customer",
    isActive: true,
  });

  const profile = await Customer.create({
    userId: user._id,
    name,
    email: normalizedEmail,
    contact: normalizedContact,
  });

  const token = issueToken(user._id);

  const isProduction = process.env.NODE_ENV === "production";
  const cookieOptions = {
    httpOnly: true,
    secure: isProduction, // true in production (HTTPS), false in development
    sameSite: isProduction ? "none" : "lax", // Use "none" in production for cross-origin support
    maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
    path: "/",
  };

  // Log cookie configuration for debugging
  console.log("Setting cookie with options:", cookieOptions);
  console.log("Environment:", process.env.NODE_ENV);

  res
    .status(201)
    .cookie("token", token, cookieOptions)
    .json({
      success: true,
      message: "Customer registered successfully.",
      data: {
        user: {
          id: user._id,
          email: user.email,
          role: user.role,
        },
        profile,
      },
    });
});

export const registerOwner = asyncHandler(async (req, res) => {
  const { name, email, password, phone, businessName } = req.body;

  if (!name || !email || !password) {
    throw new AppError("Name, email, and password are required.", 400);
  }

  const normalizedEmail = normalizeEmail(email);
  const userExists = await User.findOne({ email: normalizedEmail });
  if (userExists) {
    throw new AppError("Email already in use.", 400);
  }

  const user = await User.create({
    name,
    email: normalizedEmail,
    password,
    role: "owner",
    isActive: false,
  });

  const ownerProfile = await Owner.create({
    userId: user._id,
    name,
    email: normalizedEmail,
    phone,
    businessName,
    status: "pending",
  });

  res.status(201).json({
    success: true,
    message: "Owner registered. Waiting for admin approval.",
    data: {
      owner: ownerProfile,
    },
  });
});

export const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    throw new AppError("Please provide email and password.", 400);
  }

  const normalizedEmail = normalizeEmail(email);
  const user = await User.findOne({ email: normalizedEmail }).select(
    "+password"
  );

  if (!user) {
    throw new AppError("Invalid credentials.", 401);
  }

  const isMatch = await user.comparePassword(password);
  if (!isMatch) {
    throw new AppError("Invalid credentials.", 401);
  }

  if (!user.isActive) {
    throw new AppError("Your account is disabled or pending approval.", 403);
  }

  let ownerProfile = null;
  let customerProfile = null;

  if (user.role === "owner") {
    ownerProfile = await Owner.findOne({ userId: user._id });
    if (!ownerProfile || ownerProfile.status !== "approved") {
      throw new AppError("Your owner account has not been approved yet.", 403);
    }
  }

  if (user.role === "customer") {
    customerProfile = await Customer.findOne({ userId: user._id });
    if (!customerProfile) {
      throw new AppError(
        "Customer profile not found. Please contact support.",
        400
      );
    }
  }

  user.lastLoginAt = new Date();
  await user.save();

  const token = issueToken(user._id);

  const isProduction = process.env.NODE_ENV === "production";
  const cookieOptions = {
    httpOnly: true,
    secure: isProduction, // true in production (HTTPS), false in development
    sameSite: isProduction ? "none" : "lax", // Use "none" in production for cross-origin support
    maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
    path: "/",
  };

  // Log cookie configuration for debugging
  console.log("Setting cookie with options:", cookieOptions);
  console.log("Environment:", process.env.NODE_ENV);

  // Get full user object without password
  const fullUser = await User.findById(user._id).select("-password");

  // Determine dashboard path based on role
  let dashboardPath = "/";
  switch (fullUser.role) {
    case "admin":
      dashboardPath = "/admin/dashboard";
      break;
    case "owner":
      dashboardPath = "/owner/dashboard";
      break;
    case "customer":
      dashboardPath = "/customer/dashboard";
      break;
    default:
      dashboardPath = "/";
  }

  res.cookie("token", token, cookieOptions).json({
    success: true,
    message: "Login successful.",
    data: {
      user: {
        id: fullUser._id,
        name: fullUser.name,
        email: fullUser.email,
        role: fullUser.role,
        image: fullUser.image,
        isActive: fullUser.isActive,
        createdAt: fullUser.createdAt,
        updatedAt: fullUser.updatedAt,
      },
      owner: ownerProfile || undefined,
      customer: customerProfile || undefined,
    },
    dashboardPath: dashboardPath,
  });
});

export const getMe = asyncHandler(async (req, res) => {
  // Get fresh user data from database
  const user = await User.findById(req.user._id).select("-password");

  if (!user) {
    throw new AppError("User not found", 404);
  }

  const response = {
    user: {
      id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      image: user.image,
      isActive: user.isActive,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    },
  };

  if (req.user.role === "owner" && req.ownerProfile) {
    response.owner = req.ownerProfile;
  }

  if (req.user.role === "customer" && req.customerProfile) {
    response.customer = req.customerProfile;
  }

  res.json({
    success: true,
    data: response,
  });
});

export const logout = asyncHandler(async (req, res) => {
  const isProduction = process.env.NODE_ENV === "production";

  res.clearCookie("token", {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? "none" : "lax", // Match login cookie settings
    path: "/",
  });

  res.status(200).json({
    success: true,
    message: "Logged out successfully",
  });
});

// Update user profile
export const updateProfile = asyncHandler(async (req, res) => {
  const userId = req.user._id;
  const { name, email, contact, phone, image } = req.body;

  const user = await User.findById(userId);
  if (!user) {
    throw new AppError("User not found", 404);
  }

  // Update user fields
  if (name) user.name = name;
  if (email) user.email = normalizeEmail(email);
  if (image) user.image = image;

  await user.save();

  // Update role-specific profile
  if (user.role === "customer") {
    const customer = await Customer.findOne({ userId: user._id });
    if (customer) {
      if (name) customer.name = name;
      if (email) customer.email = normalizeEmail(email);
      if (contact) customer.contact = contact;
      if (phone) customer.phone = phone;
      await customer.save();
    }
  } else if (user.role === "owner") {
    const owner = await Owner.findOne({ userId: user._id });
    if (owner) {
      if (name) owner.name = name;
      if (email) owner.email = normalizeEmail(email);
      if (contact) owner.contact = contact;
      if (phone) owner.phone = phone;
      await owner.save();
    }
  }

  // Return updated user without password
  const updatedUser = await User.findById(userId).select("-password");

  // Don't clear or modify cookies - token remains valid
  res.status(200).json({
    success: true,
    message: "Profile updated successfully",
    data: {
      user: {
        id: updatedUser._id,
        name: updatedUser.name,
        email: updatedUser.email,
        role: updatedUser.role,
        image: updatedUser.image,
        isActive: updatedUser.isActive,
        createdAt: updatedUser.createdAt,
        updatedAt: updatedUser.updatedAt,
      },
    },
  });
});

// Forgot password - send OTP to user's email
export const forgotPassword = asyncHandler(async (req, res) => {
  const { email } = req.body;

  if (!email) {
    throw new AppError("Email is required.", 400);
  }

  const normalizedEmail = normalizeEmail(email);
  const user = await User.findOne({ email: normalizedEmail });

  if (!user) {
    // For security reasons, we don't reveal if the email exists
    return res.status(200).json({
      success: true,
      message: "If your email is registered, you will receive an OTP shortly.",
    });
  }

  // Generate a 6-digit OTP
  const otp = Math.floor(100000 + Math.random() * 900000).toString();

  // Set expiration time (15 minutes from now)
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000);

  // Save OTP to database
  await PasswordReset.findOneAndUpdate(
    { email: normalizedEmail },
    {
      email: normalizedEmail,
      otp,
      expiresAt,
      used: false,
    },
    { upsert: true, new: true }
  );

  // Log OTP generation for debugging (remove in production)
  console.log(`Generated OTP for ${normalizedEmail}: ${otp}`);

  // Configure email transporter with enhanced error handling
  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST || "smtp.gmail.com",
    port: process.env.SMTP_PORT || 587,
    secure: false, // true for 465, false for other ports
    auth: {
      user: process.env.EMAIL_USER,
      pass: process.env.EMAIL_PASS,
    },
    tls: {
      rejectUnauthorized: false, // Set to true in production
    },
  });

  // Verify transporter configuration
  try {
    await transporter.verify();
    console.log("SMTP transporter verified successfully");
  } catch (error) {
    console.error("SMTP transporter verification failed:", error);
    return res.status(500).json({
      success: false,
      message: "Email configuration error. Please contact support.",
    });
  }

  // Send email with OTP
  try {
    const mailOptions = {
      from:
        process.env.EMAIL_FROM ||
        `"BlendzHub Support" <${process.env.EMAIL_USER}>`,
      to: normalizedEmail,
      subject: "Password Reset OTP - BlendzHub",
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <h2 style="color: #333;">Password Reset Request</h2>
          <p>Hello,</p>
          <p>You have requested to reset your password. Please use the following OTP to complete the process:</p>
          <div style="background-color: #f5f5f5; padding: 15px; text-align: center; font-size: 24px; font-weight: bold; letter-spacing: 5px; margin: 20px 0;">
            ${otp}
          </div>
          <p>This OTP will expire in 15 minutes.</p>
          <p>If you did not request this, please ignore this email.</p>
          <br>
          <p>Best regards,<br>BlendzHub Team</p>
        </div>
      `,
    };

    await transporter.sendMail(mailOptions);
    console.log(`OTP email sent successfully to ${normalizedEmail}`);

    res.status(200).json({
      success: true,
      message: "If your email is registered, you will receive an OTP shortly.",
    });
  } catch (error) {
    console.error("Error sending email:", error);
    console.error("Email configuration details:", {
      host: process.env.SMTP_HOST,
      port: process.env.SMTP_PORT,
      user: process.env.EMAIL_USER
        ? `${process.env.EMAIL_USER.substring(0, 3)}...`
        : "Not set",
      pass: process.env.EMAIL_PASS ? "Set (hidden for security)" : "Not set",
      from: process.env.EMAIL_FROM,
    });

    // Return error for debugging purposes (in production, you might want to hide this)
    res.status(500).json({
      success: false,
      message: "Failed to send OTP email. Please try again later.",
      error: process.env.NODE_ENV === "development" ? error.message : undefined,
    });
  }
});

// Reset password with OTP
export const resetPassword = asyncHandler(async (req, res) => {
  const { email, otp, newPassword, confirmPassword } = req.body;

  // Validation
  if (!email || !otp || !newPassword || !confirmPassword) {
    throw new AppError("All fields are required.", 400);
  }

  if (newPassword !== confirmPassword) {
    throw new AppError("Passwords do not match.", 400);
  }

  if (newPassword.length < 6) {
    throw new AppError("Password must be at least 6 characters long.", 400);
  }

  const normalizedEmail = normalizeEmail(email);

  // Find the OTP record
  const passwordResetRecord = await PasswordReset.findOne({
    email: normalizedEmail,
    otp,
  });

  // Check if OTP exists and is valid
  if (!passwordResetRecord) {
    throw new AppError("Invalid or expired OTP.", 400);
  }

  if (passwordResetRecord.used) {
    throw new AppError("This OTP has already been used.", 400);
  }

  if (passwordResetRecord.expiresAt < new Date()) {
    throw new AppError("OTP has expired.", 400);
  }

  // Find the user
  const user = await User.findOne({ email: normalizedEmail });
  if (!user) {
    throw new AppError("User not found.", 404);
  }

  // Update password
  user.password = newPassword;
  await user.save();

  // Mark OTP as used
  passwordResetRecord.used = true;
  await passwordResetRecord.save();

  res.status(200).json({
    success: true,
    message:
      "Password reset successfully. You can now login with your new password.",
  });
});
