# Peonies

**Connected NHS & HIPAA-Aligned Consultation Capture, Wear OS Medication Companion & Offline Pharmacy Safety**

Live Deployment (Google Cloud Run — `europe-west2`, London):  
**https://peonies-web-416644305334.europe-west2.run.app**

---

## Why Peonies?

Patients leave medical appointments overwhelmed, forget half of spoken instructions, struggle to decode jargon-heavy clinic letters, risk picking up the wrong medicine strength or buying interacting over-the-counter drugs at the pharmacy, and accidentally miss or double-dose daily tablets. Meanwhile, clinicians cannot send raw patient audio or identifiable records into consumer wearable clouds or unguarded LLMs.

**Peonies** bridges a **Clinician Desktop PWA / Web Workstation** with a **Patient Mobile & Wear OS Smartwatch Companion**, using **Firebase AI Logic Hybrid Inference** (on-device **Gemini Nano** + cloud **Gemini 3+**), **HIPAA Safe Harbor local PHI de-identification**, **client-side AES-256-GCM encrypted audio sync**, and **strict domain-scoped RBAC**.

---

## Multi-Surface System Architecture

```mermaid
flowchart LR
    subgraph Clinician["Clinician Desktop PWA / Web (/clinician)"]
        C_AUTH["Mandatory Login\n(@chatpye.com RBAC)"]
        C_PAIR["1-Click Device Pairing\n(Online Devices + QR)"]
        C_PII["2-Stage HIPAA Safe Harbor Firewall\n(18-ID Regex/Mod-11 + Gemini Nano)"]
        C_AI["Firebase AI Logic Web SDK\n(ONLY_ON_DEVICE / ONLY_IN_CLOUD)"]
        C_FHIR["Confirmed-Only FHIR R4 Export\n(Composition + MedicationRequest + Observation)"]
    end

    subgraph Cloud["Google Cloud & Firebase (BAA-Aligned Core)"]
        AUTH["Firebase Auth\n(Google OAuth + Email/Password)"]
        FS["Cloud Firestore (europe-west2)\nZero-Trust RBAC + Clinician-Patient Links"]
        GCS["Cloud Storage (AES-256-GCM)\nEncrypted Consultation Audio Blobs"]
        GEMINI["Gemini 3.8 Flash / 3.5 Flash-Lite\n& Gemini 3.8 Flash TTS"]
        RUN["Google Cloud Run\n(Next.js 15 PWA — europe-west2)"]
    end

    subgraph Patient["Patient Ecosystem (Mobile Web, Android Phone & Wear OS)"]
        P_AUTH["Mandatory Login\n(Google OAuth / Email)"]
        P_REC["Remote / Solo Audio Capture\n+ AES-256-GCM Encryption"]
        P_PHARM["UK Pharmacy Safety Scanner\n(GS1 DataMatrix + Label OCR + OTC Check)"]
        P_VOICE["Grounded Voice Q&A + Gemini TTS\n+ Deterministic 999/111 Guardrail"]
        P_WATCH["Wear OS Companion (:wear)\nAudioRecord + Haptic Meds + Offline ICE"]
    end

    C_AUTH --> AUTH
    P_AUTH --> AUTH
    C_PAIR <-->|"devicePresence + liveSessions"| FS
    P_WATCH <-->|"Wear Data Layer ChannelClient"| P_REC
    P_REC -->|"AES-256-GCM .enc upload"| GCS
    GCS -->|"Client-side Decrypt"| C_PII
    C_PII -->|"De-identified Only"| C_AI --> GEMINI
    C_AI -->|"Confirmed CarePackage"| FS --> P_VOICE
    C_FHIR --> FS
```

---

## Connected Pairing & Consultation Sequence

```mermaid
sequenceDiagram
    actor Clinician as Clinician (@chatpye.com)
    participant FS as Cloud Firestore
    participant GCS as Cloud Storage (AES-256-GCM)
    actor Patient as Patient (Mobile / Wear OS)

    Patient->>FS: Sign in (Google) -> Publish live devicePresence
    Clinician->>FS: Sign in (@chatpye.com) -> Click "Pair device" -> Pair & Connect
    FS-->>Patient: Real-time push: "Clinician wants to pair"
    Patient->>FS: Tap "Accept & pair" (binds clinicianPatientLinks)
    Clinician->>FS: Click "Start device recording"
    FS-->>Patient: Auto-start encrypted recording (Mobile / Wear OS)
    Patient->>FS: Tap Watch Bookmark during key dosage instruction
    Patient->>GCS: Encrypt audio locally (AES-256-GCM) & upload .enc blob
    Patient->>FS: Update session status = AUDIO_SYNCED
    Clinician->>GCS: Download & decrypt audio locally -> Transcribe
    Clinician->>Clinician: Run 2-Stage HIPAA Safe Harbor Firewall (On-Device Nano)
    Clinician->>Clinician: Synthesize SOAP + Extracted Meds + Verify Evidence Quotes
    Clinician->>FS: Click "Confirm & push" (Unlocks FHIR R4 Bundle)
    FS-->>Patient: Live Care Card + Meds + Pharmacy Rules + Watch Haptics updated!
```

---

## Role-Based Access Control (RBAC) & Zero Data Leakage

| Role | Allowed Accounts | Authorized Surfaces | Firestore & Storage Isolation |
| :--- | :--- | :--- | :--- |
| **Clinician** | Verified **`@chatpye.com`** accounts (Google or Email) | `/clinician` Workstation + `/companion` | Reads/writes own `patients`, `encounters`, and `clinicianPatientLinks`. Cannot read unlinked patients' records. |
| **Patient** | Any **Google** or **Email/Password** account | `/companion` Mobile Web, Android `:app`, Wear OS `:wear` | Strictly blocked from `/clinician` and `encounters/*`. Reads ONLY `PUBLISHED` `carePackages` bound to their `uid`. |
| **Anonymous** | Disabled (`anonymous: false`) | Blocked | Mandatory sign-in enforced in UI (`AuthGate`), `firestore.rules`, and `storage.rules`. |

---

## HIPAA Compliance & Hybrid AI Routing

Peonies follows Google Cloud's shared-responsibility HIPAA architecture:

1. **Automated HIPAA Safe Harbor De-Identification (45 CFR § 164.514(b)(2)):** Every transcript passes through a deterministic 18-identifier scrubber (Names, UK NHS Mod-11, US SSNs, DOBs, UK Postcodes, US ZIPs, Phones/Fax, Emails, MRNs, Addresses, URLs/IPs) followed by **on-device Gemini Nano (`InferenceMode.ONLY_ON_DEVICE`)** before cloud synthesis.
2. **Client-Side AES-256-GCM Audio Encryption:** Recorded audio on Mobile, Wear OS, or uploaded wearable clips (e.g., external recorders/Amazon Bee exports) is encrypted client-side using Web Crypto / JCA **AES-256-GCM** before reaching Cloud Storage.
3. **BAA-Covered Infrastructure Core:** Cloud Run, Cloud Firestore, Cloud Storage, and Vertex AI / Identity Platform (enterprise upgrade path under a signed Google Cloud BAA). Zero PHI is sent to Analytics, Crashlytics, or third-party consumer wearable clouds.
4. **Immutable Compliance Audit Trail:** Append-only `auditEvents` log every pairing, audio upload, confirmation, and dose check with zero PHI payloads.

| Capability | Execution Tier | Firebase AI Logic Mode | Model |
| :--- | :--- | :--- | :--- |
| **HIPAA PHI Firewall (Stage 2)** | On-Device Only (Fail-Closed) | `InferenceMode.ONLY_ON_DEVICE` | Gemini Nano |
| **Audio Transcription & Clinical SOAP / Med Extraction** | Cloud (De-identified / Encrypted) | `InferenceMode.ONLY_IN_CLOUD` | `gemini-3.8-flash` |
| **NHS Letter Simplifier, 7-Language Translation & Voice Q&A** | Hybrid (Offline-First) | `InferenceMode.PREFER_ON_DEVICE` | Gemini Nano → `gemini-3.5-flash-lite` |
| **Natural Spoken Voice Output (24 kHz PCM)** | Cloud Streaming + Offline TTS Fallback | `ResponseModality.AUDIO` | `gemini-3.8-flash-tts` (Voice `Kore`) |

---

## Repository Structure

```text
peonies/
├── apps/
│   ├── web/                    # Next.js 15 App Router Desktop PWA & Mobile Web
│   │   ├── src/app/clinician/  # @chatpye.com Clinician Workstation + 1-Click Pair Drawer
│   │   ├── src/app/companion/  # Patient Companion (Live Sync, Voice, Pharmacy, Meds, Watch)
│   │   ├── src/components/     # AuthGate, AuthControl (Portal), AudioWaveform, QrMatrix
│   │   └── src/lib/            # firebase.ts, hybridAI.ts, hipaaCrypto.ts, careStore.ts
│   └── android/                # Multi-module Kotlin + Jetpack Compose Gradle project
│       ├── core/               # UkPiiFirewall, AesGcmAudioCipher, PharmacySafetyEngine, RedFlagGuard
│       ├── app/                # Android Phone Companion (Firebase AI Logic, Health Connect, Live Sync)
│       └── wear/               # Wear OS Companion (AudioRecord stream, Haptic Meds, Offline ICE)
├── packages/
│   └── contracts/              # Shared TypeScript HIPAA scrubber, dynamic clinical extractor,
│                               # UK GS1 DataMatrix pharmacy verifier, FHIR R4 adapter + Vitest suite
├── firebase/
│   ├── firestore.rules         # Zero-trust @chatpye.com RBAC + clinicianPatientLinks + liveSessions
│   ├── storage.rules           # AES-256-GCM encrypted consultation audio access rules
│   ├── firestore.indexes.json
│   ├── functions/              # Cloud Functions (claim redemption & role assignment)
│   └── tests/                  # Firestore Security Rules Emulator test suite
├── Dockerfile                  # Production multi-stage container for Google Cloud Run
├── cloudbuild.yaml             # Cloud Build pipeline targeting europe-west2 Artifact Registry
└── LICENSE                     # Apache 2.0
```

---

## Local Development & Verification

```bash
# 1. Install workspace dependencies
npm install

# 2. Run all clinical, HIPAA Safe Harbor, Pharmacy & FHIR unit tests
npm test

# 3. Copy Firebase Web config and run Next.js locally
cp apps/web/.env.example apps/web/.env.local
npm run dev:web
```

### Android Phone & Wear OS Emulators (Zero Hardware Required)
1. Open `apps/android` in **Android Studio** and place your `google-services.json` in `apps/android/app/`.
2. Launch a **Pixel Phone AVD** + **Wear OS Round AVD** paired via **Device Manager → Pair Wearable**.
3. Run `:app` on the Phone Emulator and `:wear` on the Watch Emulator. Sign in with Google to appear live in the Clinician Workstation's **Pair device** list.

### Deploy Rules, Storage & Google Cloud Run

```bash
# Deploy Auth providers, Firestore rules/indexes, and Cloud Storage rules
npx -y firebase-tools@latest deploy --only auth,firestore,storage

# Build and deploy to Google Cloud Run (europe-west2)
gcloud builds submit --region=europe-west2 --config=cloudbuild.yaml .
gcloud run deploy peonies-web \
  --image=europe-west2-docker.pkg.dev/<PROJECT_ID>/peonies/peonies-web:latest \
  --region=europe-west2 --allow-unauthenticated
```

> **Clinical Safety Notice:** Peonies is a clinician-verified care companion and medication safety aid. It does not autonomously diagnose conditions or modify prescriptions. In a medical emergency, call **999** (UK) or **911** (US).
