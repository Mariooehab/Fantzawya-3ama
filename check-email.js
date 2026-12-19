
import { initializeApp, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { readFileSync } from "node:fs";

const serviceAccount = JSON.parse(
    readFileSync("./serviceAccountKey.json", "utf8")
);

initializeApp({
    credential: cert(serviceAccount)
});

const uid = "5XRPyWKwj6grwt3ghLxQBvfpJUD3";

try {
    const auth = getAuth();
    const user = await auth.getUser(uid);

    if (user.email !== "untiban59@gmail.com") {
        throw new Error("Owner email does not match!");
    }

    if (user.emailVerified) {
        console.log("Email is already verified.");
    } else {
        await auth.updateUser(uid, {
            emailVerified: true
        });

        console.log("Owner email verified successfully!");
    }

    const updatedUser = await auth.getUser(uid);
    console.log("Email Verified:", updatedUser.emailVerified);

} catch (error) {
    console.error("Error:", error.message);
    process.exitCode = 1;
}
