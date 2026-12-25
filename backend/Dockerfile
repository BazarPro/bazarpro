# BazarPro backend (replaces convex-backend and convex-init).
# Build from the repository root, the mail and error texts come from src/locales and
# the text limits from src/shared/textLimits.json (shared with the forms):
#   docker build -f backend/Dockerfile .
# The compiler runs on the build machine and cross-compiles for the other architecture:
# emulated by QEMU the arm64 build of a release took 90 minutes and held up the deploy.
FROM --platform=$BUILDPLATFORM rust:1.99-slim AS builder

ARG TARGETARCH
# Debian's names of both compilers; the one of the build machine is installed already
ENV CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_LINKER=x86_64-linux-gnu-gcc \
    CARGO_TARGET_AARCH64_UNKNOWN_LINUX_GNU_LINKER=aarch64-linux-gnu-gcc
RUN set -e; \
    case "$TARGETARCH" in \
      amd64) target=x86_64-unknown-linux-gnu; gcc=gcc-x86-64-linux-gnu ;; \
      arm64) target=aarch64-unknown-linux-gnu; gcc=gcc-aarch64-linux-gnu ;; \
      *) echo "Unsupported architecture: $TARGETARCH" >&2; exit 1 ;; \
    esac; \
    echo "$target" > /rust-target; \
    rustup target add "$target"; \
    if [ "$TARGETARCH" != "$(dpkg --print-architecture)" ]; then \
      apt-get update; \
      apt-get install -y --no-install-recommends "$gcc" "libc6-dev-$TARGETARCH-cross"; \
      rm -rf /var/lib/apt/lists/*; \
    fi

WORKDIR /app/backend
COPY backend/Cargo.toml backend/Cargo.lock ./
# Build the dependencies once, so code changes do not rebuild them
RUN mkdir src && echo 'fn main() {}' > src/main.rs && touch src/lib.rs \
    && cargo build --release --target "$(cat /rust-target)" && rm -rf src
COPY src/locales /app/src/locales
COPY src/shared/textLimits.json /app/src/shared/textLimits.json
COPY src/assets/postal-centroids.json /app/src/assets/postal-centroids.json
COPY backend/migrations ./migrations
COPY backend/src ./src
RUN touch src/main.rs src/lib.rs && cargo build --release --target "$(cat /rust-target)" \
    && cp "target/$(cat /rust-target)/release/bazarpro-backend" /bazarpro-backend

FROM debian:trixie-slim

RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl \
    && rm -rf /var/lib/apt/lists/*
COPY --from=builder /bazarpro-backend /usr/local/bin/bazarpro-backend
# Uploaded files without S3 (STORAGE_DIR); mount a volume here
RUN mkdir -p /data/files && chown nobody /data/files
VOLUME /data/files

USER nobody
EXPOSE 3000
ENV LISTEN_ADDR=0.0.0.0:3000

HEALTHCHECK --interval=10s --timeout=3s --start-period=5s \
  CMD curl -fs http://127.0.0.1:3000/healthz || exit 1

CMD ["bazarpro-backend"]
