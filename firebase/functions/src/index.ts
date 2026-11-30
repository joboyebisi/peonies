import { createHash } from "crypto";
import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";

initializeApp();
const db = getFirestore();

function sha256(value: string): string {
  return createHash("sha256").update(value.trim().toUpperCase()).digest("hex");
}

/**
 * Redeems a single-use, 15-minute expiring 6-digit / QR Claim Token and binds
 * the published CarePackage exclusively to the authenticated patient's UID.
 */
export const redeemCarePackageToken = onCall(
  { enforceAppCheck: process.env.FUNCTIONS_EMULATOR !== "true" },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError("unauthenticated", "Sign in required to claim a care package.");
    }
    const rawCode = String(request.data?.claimCode ?? "").trim();
    if (!/^[A-Z0-9]{6}$/i.test(rawCode)) {
      throw new HttpsError("invalid-argument", "Claim code must be a 6-character alphanumeric code.");
    }

    const codeHash = sha256(rawCode);
    const tokenRef = db.collection("claimTokens").doc(codeHash);

    const result = await db.runTransaction(async (tx) => {
      const tokenSnap = await tx.get(tokenRef);
      if (!tokenSnap.exists) {
        throw new HttpsError("not-found", "Invalid or expired claim code.");
      }

      const tokenData = tokenSnap.data()!;
      if (tokenData.claimedByUid) {
        throw new HttpsError("failed-precondition", "This claim code has already been redeemed.");
      }

      const expiresAt: Timestamp = tokenData.expiresAt;
      if (expiresAt.toMillis() < Date.now()) {
        throw new HttpsError("deadline-exceeded", "This claim code has expired. Request a new code from your clinician.");
      }

      const packageRef = db.collection("carePackages").doc(tokenData.packageId);
      const packageSnap = await tx.get(packageRef);
      if (!packageSnap.exists) {
        throw new HttpsError("not-found", "Linked care package not found.");
      }

      tx.update(tokenRef, {
        claimedByUid: request.auth!.uid,
        claimedAt: Timestamp.now(),
      });
      tx.update(packageRef, {
        patientUid: request.auth!.uid,
        claimedAt: Timestamp.now(),
      });
      tx.set(db.collection("auditEvents").doc(), {
        actorUid: request.auth!.uid,
        actorRole: "patient",
        action: "CARE_PACKAGE_CLAIMED",
        targetId: tokenData.packageId,
        timestamp: Timestamp.now(),
      });

      return { packageId: tokenData.packageId };
    });

    return result;
  }
);

/**
 * Assigns a validated Peonies role custom claim ('clinician' | 'patient' | 'carer').
 * In production, clinician role issuance should be gated by NHS email / admin approval.
 */
export const assignUserRole = onCall(
  { enforceAppCheck: process.env.FUNCTIONS_EMULATOR !== "true" },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError("unauthenticated", "Authentication required.");
    }
    const requestedRole = String(request.data?.role ?? "");
    if (!["clinician", "patient", "carer"].includes(requestedRole)) {
      throw new HttpsError("invalid-argument", "Invalid Peonies role.");
    }

    await getAuth().setCustomUserClaims(request.auth.uid, { role: requestedRole });
    await db.collection("users").doc(request.auth.uid).set(
      {
        role: requestedRole,
        updatedAt: Timestamp.now(),
      },
      { merge: true }
    );

    return { uid: request.auth.uid, role: requestedRole };
  }
);
