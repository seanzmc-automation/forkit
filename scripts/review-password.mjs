// Makes a new password for the recipe review page. The server only needs the
// SHA-256 value. Safe without a slow hash because the password is 192 random bits.
import { createHash, randomBytes } from "node:crypto";

const password = randomBytes(24).toString("base64url");
console.log(`Password, for your password manager only:\n${password}\n`);
console.log(`RECIPE_REVIEW_PASSWORD_SHA256, for the Railway service:\n${createHash("sha256").update(password).digest("hex")}`);
