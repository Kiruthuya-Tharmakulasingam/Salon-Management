import dotenv from "dotenv";
dotenv.config();

const requiredVars = ["EMAIL_USER", "EMAIL_PASS", "SMTP_HOST", "SMTP_PORT"];
const missingVars = [];

console.log("Checking environment variables...");

requiredVars.forEach((varName) => {
  if (!process.env[varName]) {
    missingVars.push(varName);
    console.log(`❌ ${varName} is MISSING`);
  } else {
    console.log(`✅ ${varName} is SET`);
  }
});

if (missingVars.length > 0) {
  console.log("\nSummary: The following variables are missing:");
  missingVars.forEach((v) => console.log(`- ${v}`));
  process.exit(1);
} else {
  console.log("\nAll required email variables are set.");
  process.exit(0);
}
