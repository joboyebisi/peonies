# syntax=docker/dockerfile:1

FROM node:22-alpine AS builder
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/contracts/package.json ./packages/contracts/
COPY apps/web/package.json ./apps/web/
COPY firebase/functions/package.json ./firebase/functions/
COPY firebase/tests/package.json ./firebase/tests/
RUN npm ci

COPY packages/contracts ./packages/contracts
COPY apps/web ./apps/web

ARG NEXT_PUBLIC_FIREBASE_API_KEY
ARG NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN
ARG NEXT_PUBLIC_FIREBASE_PROJECT_ID
ARG NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET
ARG NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID
ARG NEXT_PUBLIC_FIREBASE_APP_ID
ARG NEXT_PUBLIC_RECAPTCHA_ENTERPRISE_KEY
ARG NEXT_PUBLIC_FIREBASE_CLOUD_MODEL=gemini-3.8-flash
ARG NEXT_PUBLIC_FIREBASE_FALLBACK_MODEL=gemini-3.5-flash-lite
ARG NEXT_PUBLIC_FIREBASE_TTS_MODEL=gemini-3.8-flash-tts

ENV NEXT_PUBLIC_FIREBASE_API_KEY=$NEXT_PUBLIC_FIREBASE_API_KEY \
    NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=$NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN \
    NEXT_PUBLIC_FIREBASE_PROJECT_ID=$NEXT_PUBLIC_FIREBASE_PROJECT_ID \
    NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=$NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET \
    NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=$NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID \
    NEXT_PUBLIC_FIREBASE_APP_ID=$NEXT_PUBLIC_FIREBASE_APP_ID \
    NEXT_PUBLIC_RECAPTCHA_ENTERPRISE_KEY=$NEXT_PUBLIC_RECAPTCHA_ENTERPRISE_KEY \
    NEXT_PUBLIC_FIREBASE_CLOUD_MODEL=$NEXT_PUBLIC_FIREBASE_CLOUD_MODEL \
    NEXT_PUBLIC_FIREBASE_FALLBACK_MODEL=$NEXT_PUBLIC_FIREBASE_FALLBACK_MODEL \
    NEXT_PUBLIC_FIREBASE_TTS_MODEL=$NEXT_PUBLIC_FIREBASE_TTS_MODEL \
    NEXT_TELEMETRY_DISABLED=1

RUN npm --workspace=@peonies/contracts run build
RUN npm --workspace=@peonies/web run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=8080

COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/contracts/package.json ./packages/contracts/package.json
COPY --from=builder /app/packages/contracts/dist ./packages/contracts/dist
COPY --from=builder /app/apps/web/package.json ./apps/web/package.json
COPY --from=builder /app/apps/web/next.config.ts ./apps/web/next.config.ts
COPY --from=builder /app/apps/web/public ./apps/web/public
COPY --from=builder /app/apps/web/.next ./apps/web/.next

WORKDIR /app/apps/web
EXPOSE 8080
CMD ["sh", "-c", "exec node /app/node_modules/next/dist/bin/next start -H 0.0.0.0 -p ${PORT:-8080}"]
