const { createHash, webcrypto } = require("node:crypto");
const { applicationDefault, initializeApp } = require("firebase-admin/app");
const { FieldValue, getFirestore } = require("firebase-admin/firestore");

const PROJECT_ID = process.env.GOOGLE_CLOUD_PROJECT || process.env.GCLOUD_PROJECT || "fantzawya-3ama";
const INVITE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const INVITE_LENGTH = 26;
const APPLY_CHANGES = process.argv.includes("--apply");
const DRY_RUN = process.argv.includes("--dry-run") || !APPLY_CHANGES;
let db;

function generateInviteCode() {
    const bytes = new Uint8Array(INVITE_LENGTH);
    webcrypto.getRandomValues(bytes);
    return [...bytes].map(byte => INVITE_ALPHABET[byte & 31]).join("");
}

function hashInviteCode(code) {
    return createHash("sha256").update(code, "utf8").digest("hex");
}

function validInviteCode(code) {
    return typeof code === "string" &&
        new RegExp(`^[${INVITE_ALPHABET}]{${INVITE_LENGTH}}$`).test(code);
}

function normalizeLegacyCode(code) {
    return typeof code === "string" ? code.trim().replace(/\s+/g, "").toUpperCase() : "";
}

async function findUniqueInvite(transaction, plannedHashes) {
    for (let attempt = 0; attempt < 10; attempt++) {
        const code = generateInviteCode();
        const lookupHash = hashInviteCode(code);
        if (plannedHashes.has(lookupHash)) continue;
        const lookupRef = db.collection("leagueInviteLookups").doc(lookupHash);
        const lookupSnapshot = await transaction.get(lookupRef);
        if (!lookupSnapshot.exists) {
            plannedHashes.add(lookupHash);
            return { code, lookupHash, lookupRef };
        }
    }
    throw new Error("Could not allocate a unique invite token.");
}

async function migrateLeague(leagueRef, plannedHashes) {
    return db.runTransaction(async transaction => {
        const [leagueSnapshot, inviteSnapshot] = await Promise.all([
            transaction.get(leagueRef),
            transaction.get(leagueRef.collection("private").doc("invite"))
        ]);
        if (!leagueSnapshot.exists) return "missing";

        const league = leagueSnapshot.data();
        const inviteRef = leagueRef.collection("private").doc("invite");
        const invite = inviteSnapshot.exists ? inviteSnapshot.data() : null;
        const priorHash = invite?.lookupHash ||
            (validInviteCode(invite?.code) ? hashInviteCode(invite.code) : "");
        const priorLookupRef = /^[0-9a-f]{64}$/.test(priorHash)
            ? db.collection("leagueInviteLookups").doc(priorHash)
            : null;
        const priorLookupSnapshot = priorLookupRef
            ? await transaction.get(priorLookupRef)
            : null;

        const priorCodeHashMatches = validInviteCode(invite?.code) &&
            hashInviteCode(invite.code) === invite.lookupHash;
        const priorLookupMatches = priorLookupSnapshot?.exists &&
            priorLookupSnapshot.data().leagueId === leagueRef.id &&
            priorLookupSnapshot.data().active === invite?.active;

        if (priorCodeHashMatches && priorLookupMatches) {
            if (!Object.prototype.hasOwnProperty.call(league, "inviteCode")) return "already-migrated";
            if (!DRY_RUN) transaction.update(leagueRef, { inviteCode: FieldValue.delete() });
            return "removed-legacy-field";
        }

        const nextInvite = await findUniqueInvite(transaction, plannedHashes);
        const ownerUid = league.ownerUid;
        if (typeof ownerUid !== "string" || !Array.isArray(league.memberUids) ||
            !league.memberUids.includes(ownerUid)) {
            throw new Error("League owner or membership data is invalid.");
        }

        if (!DRY_RUN) {
            if (priorLookupSnapshot?.exists &&
                priorLookupSnapshot.data().leagueId === leagueRef.id &&
                priorLookupSnapshot.data().active === true) {
                transaction.update(priorLookupRef, { active: false });
            }
            transaction.set(inviteRef, {
                code: nextInvite.code,
                lookupHash: nextInvite.lookupHash,
                active: true,
                createdBy: ownerUid,
                createdAt: FieldValue.serverTimestamp(),
                updatedAt: FieldValue.serverTimestamp()
            });
            transaction.set(nextInvite.lookupRef, {
                leagueId: leagueRef.id,
                active: true,
                createdAt: FieldValue.serverTimestamp()
            });
            if (Object.prototype.hasOwnProperty.call(league, "inviteCode")) {
                transaction.update(leagueRef, { inviteCode: FieldValue.delete() });
            }
        }

        return "migrated";
    });
}

async function main() {
    initializeApp({
        credential: applicationDefault(),
        projectId: PROJECT_ID
    });
    db = getFirestore();

    console.info(`${DRY_RUN ? "DRY RUN" : "APPLY"} for project ${PROJECT_ID}.`);
    if (DRY_RUN) console.info("No documents will be changed. Use --apply to write migration changes.");

    const leaguesSnapshot = await db.collection("leagues").get();
    const legacyCodeGroups = new Map();
    leaguesSnapshot.forEach(snapshot => {
        const legacyCode = normalizeLegacyCode(snapshot.data().inviteCode);
        if (legacyCode) legacyCodeGroups.set(legacyCode, (legacyCodeGroups.get(legacyCode) || 0) + 1);
    });
    const duplicateGroups = [...legacyCodeGroups.values()].filter(count => count > 1).length;
    const plannedHashes = new Set();
    const results = {
        migrated: 0,
        removedLegacyField: 0,
        alreadyMigrated: 0,
        missing: 0,
        failed: 0
    };

    for (const leagueDoc of leaguesSnapshot.docs) {
        try {
            const result = await migrateLeague(leagueDoc.ref, plannedHashes);
            if (result === "migrated") results.migrated++;
            else if (result === "removed-legacy-field") results.removedLegacyField++;
            else if (result === "already-migrated") results.alreadyMigrated++;
            else results.missing++;
        } catch (error) {
            results.failed++;
            console.error(`League ${leagueDoc.id} migration failed: ${error.message || "Unknown error"}`);
        }
    }

    console.info(JSON.stringify({ ...results, duplicateLegacyCodeGroups: duplicateGroups }, null, 2));
    if (results.failed) process.exitCode = 1;
}

main().catch(error => {
    console.error(`Migration stopped: ${error.message || "Unknown error"}`);
    process.exitCode = 1;
});
