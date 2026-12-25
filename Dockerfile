# Build stage, once on the build machine: its output is the same for every architecture
FROM --platform=$BUILDPLATFORM node:24-slim AS builder

WORKDIR /app

# Install dependencies; the lock file also names the marketing site (npm workspace, #68)
COPY package.json package-lock.json ./
COPY apps/site/package.json ./apps/site/
# Local packages of package.json (file:plugins/…)
COPY plugins ./plugins
RUN npm ci

# The image model of the photo suggestions, in a layer of its own: it stays in the layer
# cache until the model changes, instead of coming from Hugging Face on every build
COPY scripts/fetch-photo-model.ts ./scripts/
COPY src/lib/photoSuggestions/model.ts ./src/lib/photoSuggestions/
RUN node scripts/fetch-photo-model.ts

# Copy source code
COPY . .

# Backend the build-time sitemap reads from, e.g. https://bazarpro.de (its /api);
# without it the sitemap lists the static pages only
ARG BACKEND_URL
ARG DOMAIN_NAME
ARG VITE_SITE_URL
ARG VITE_APP_VERSION
ENV BACKEND_URL=$BACKEND_URL
ENV DOMAIN_NAME=$DOMAIN_NAME
ENV VITE_SITE_URL=$VITE_SITE_URL
ENV VITE_APP_VERSION=$VITE_APP_VERSION

# Build the application
RUN npm run build:web
ARG PUBLIC_PLAUSIBLE_API_HOST
RUN SITE_URL=https://${DOMAIN_NAME:-bazarpro.de} PUBLIC_APP_URL=https://app.${DOMAIN_NAME:-bazarpro.de} \
    PUBLIC_PLAUSIBLE_DOMAIN=${DOMAIN_NAME:-bazarpro.de} npm run build -w apps/site

# Production stage: Node server with server-side SEO (server/index.ts).
# Node 24 runs the TypeScript sources directly (type stripping), no build step.
FROM node:24-alpine

WORKDIR /app

ARG VITE_SITE_URL
# The backend image (backend/Dockerfile) answers under the same domain at /api;
# BACKEND_URL is its address inside the network, for server-side SEO
ENV NODE_ENV=production \
    PORT=8080 \
    BACKEND_URL=http://backend:3000 \
    SITE_URL=$VITE_SITE_URL \
    BUILD_SITE_URL=$VITE_SITE_URL

COPY package.json ./
COPY server ./server
# Code the web server shares with the app (server/dockerfile.test.ts checks the list)
COPY src/lib/markdown.ts ./src/lib/markdown.ts
COPY src/shared/productLinks.ts ./src/shared/productLinks.ts
COPY src/shared/appRoutes.ts ./src/shared/appRoutes.ts
COPY src/shared/eventJsonLd.ts ./src/shared/eventJsonLd.ts
COPY src/shared/constants.ts ./src/shared/constants.ts
COPY src/shared/localizedRoutes.ts ./src/shared/localizedRoutes.ts
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/apps/site/dist ./marketing

USER node
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s \
  CMD node -e "fetch('http://127.0.0.1:8080/healthz').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server/index.ts"]
