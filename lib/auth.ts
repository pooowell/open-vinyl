import { betterAuth } from "better-auth";
import { username } from "better-auth/plugins";
import { getDb } from "@/lib/db";

export const ownerUsername = () =>
  (process.env.OWNER_USERNAME || "jhn").toLowerCase();
function createAuth() {
  if (!process.env.BETTER_AUTH_SECRET)
    throw new Error("Sign-in is not configured.");
  return betterAuth({
    appName: "Vinyl Destination",
    baseURL: process.env.BETTER_AUTH_URL,
    basePath: `${process.env.NEXT_PUBLIC_APP_BASE_PATH || ""}/api/auth`,
    secret: process.env.BETTER_AUTH_SECRET,
    database: getDb(),
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: 12,
    },
    plugins: [username({ minUsernameLength: 3, immutableUsername: true })],
    session: { expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },
    rateLimit: {
      enabled: true,
      storage: "database",
      window: 60,
      max: 30,
      customRules: { "/sign-in/username": { window: 60, max: 5 } },
    },
    user: { deleteUser: { enabled: false } },
  });
}
let auth: ReturnType<typeof createAuth> | undefined;
export function getAuth() {
  return (auth ??= createAuth());
}
