import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, updateDoc } from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";

const RULES_PATH = resolve(process.cwd(), "../firestore.rules");

let testEnv: RulesTestEnvironment;

describe("Peonies Zero-Trust Firestore Security Rules", () => {
  beforeAll(async () => {
    testEnv = await initializeTestEnvironment({
      projectId: "peonies-rules-test",
      firestore: {
        rules: readFileSync(RULES_PATH, "utf8"),
        host: "127.0.0.1",
        port: 8080,
      },
    });
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();
  });

  afterAll(async () => {
    await testEnv.cleanup();
  });

  it("blocks patients from reading clinician DRAFT encounters and blocks FHIR on DRAFT", async () => {
    const clinicianDb = testEnv
      .authenticatedContext("clin-1", { role: "clinician" })
      .firestore();
    const patientDb = testEnv
      .authenticatedContext("pat-1", { role: "patient" })
      .firestore();

    // Clinician cannot create a DRAFT containing fhirBundle
    await assertFails(
      setDoc(doc(clinicianDb, "encounters/enc-bad"), {
        clinicianUid: "clin-1",
        status: "DRAFT",
        consent: { piiFirewallActive: true },
        fhirBundle: { resourceType: "Bundle" },
      })
    );

    // Clinician can create a valid DRAFT without fhirBundle
    await assertSucceeds(
      setDoc(doc(clinicianDb, "encounters/enc-1"), {
        clinicianUid: "clin-1",
        status: "DRAFT",
        consent: { piiFirewallActive: true },
      })
    );

    // Patient is strictly blocked from reading encounters
    await assertFails(getDoc(doc(patientDb, "encounters/enc-1")));

    // Clinician can transition DRAFT -> CONFIRMED with fhirBundle
    await assertSucceeds(
      updateDoc(doc(clinicianDb, "encounters/enc-1"), {
        status: "CONFIRMED",
        fhirBundle: { resourceType: "Bundle" },
      })
    );
  });

  it("prevents patients from forging CLINICIAN_VERIFIED or reading another patient's CarePackage", async () => {
    const clinicianDb = testEnv
      .authenticatedContext("clin-1", { role: "clinician" })
      .firestore();
    const pat1Db = testEnv.authenticatedContext("pat-1", { role: "patient" }).firestore();
    const pat2Db = testEnv.authenticatedContext("pat-2", { role: "patient" }).firestore();

    // Patient cannot create CLINICIAN_VERIFIED package
    await assertFails(
      setDoc(doc(pat1Db, "carePackages/pkg-forged"), {
        patientUid: "pat-1",
        verificationState: "CLINICIAN_VERIFIED",
        status: "PUBLISHED",
      })
    );

    // Patient CAN create PATIENT_CAPTURED package for themselves
    await assertSucceeds(
      setDoc(doc(pat1Db, "carePackages/pkg-self"), {
        patientUid: "pat-1",
        verificationState: "PATIENT_CAPTURED",
        status: "PUBLISHED",
      })
    );

    // Clinician publishes verified package for pat-1
    await assertSucceeds(
      setDoc(doc(clinicianDb, "carePackages/pkg-1"), {
        clinicianUid: "clin-1",
        patientUid: "pat-1",
        verificationState: "CLINICIAN_VERIFIED",
        status: "PUBLISHED",
      })
    );

    await assertSucceeds(getDoc(doc(pat1Db, "carePackages/pkg-1")));
    await assertFails(getDoc(doc(pat2Db, "carePackages/pkg-1")));
  });

  it("enforces opt-in sharing on patient vitalsSnapshots and append-only auditEvents", async () => {
    const clinicianDb = testEnv
      .authenticatedContext("clin-1", { role: "clinician" })
      .firestore();
    const patDb = testEnv.authenticatedContext("pat-1", { role: "patient" }).firestore();

    // Unshared vitals snapshot is private to patient
    await assertSucceeds(
      setDoc(doc(patDb, "users/pat-1/vitalsSnapshots/v1"), {
        metrics: { avgHeartRateBpm: 72 },
      })
    );
    await assertFails(getDoc(doc(clinicianDb, "users/pat-1/vitalsSnapshots/v1")));

    // Opt-in sharing grants clinician read access
    await assertSucceeds(
      updateDoc(doc(patDb, "users/pat-1/vitalsSnapshots/v1"), {
        sharedWithClinicianUid: "clin-1",
      })
    );
    await assertSucceeds(getDoc(doc(clinicianDb, "users/pat-1/vitalsSnapshots/v1")));

    // Audit events are append-only
    await assertSucceeds(
      setDoc(doc(patDb, "auditEvents/evt-1"), {
        actorUid: "pat-1",
        action: "DOSE_CONFIRMED",
      })
    );
    await assertFails(updateDoc(doc(patDb, "auditEvents/evt-1"), { action: "TAMPERED" }));
  });
});
