# Base images are pinned by digest so a rebuild of the same commit gets the
# same base. Bump the tag and digest together.
# Build stage
FROM node:24.23.0-alpine@sha256:c20202e30389495313c0525dea9595a486ff2b09dda6bdf40bf95706e2498a54 AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# The same opaque id the backend reports, so a browser error report names the
# bundle that raised it (a stale tab can run an older one than the server).
ARG BUILD_ID=
RUN VITE_BUILD_ID="$BUILD_ID" npm run build

# Production stage
FROM nginx:1.31.0-alpine@sha256:2f07d83bf561b506400dc183b1b2003803e39efbd22451f848adaba14d28c7c7
COPY --from=builder /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY security-headers.conf /etc/nginx/snippets/security-headers.conf
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
