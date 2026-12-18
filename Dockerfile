# ── Build stage ──────────────────────────────────────────────────────────────
FROM node:24.22.1-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

# ── Production stage ──────────────────────────────────────────────────────────
FROM node:24.22.1-alpine AS production
WORKDIR /app
ENV NODE_ENV=production

COPY package*.json ./
RUN npm ci --omit=dev

COPY --from=builder /app/dist ./dist

# Sin privilegios de root (la imagen oficial ya trae el usuario "node").
USER node

EXPOSE 3000
CMD ["node", "dist/main"]
