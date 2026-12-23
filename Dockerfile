# Two images from one file:
#   api     the API alone. docker-compose.yml and docker-compose.prod.yml build
#           it (target: api) and put nginx from ../frontend in front of it.
#   render  the last stage, so the default: the API serving the built frontend
#           too, the whole app at one address (Render, docs/DEPLOY-RENDER.md).

FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build

FROM node:24-slim AS api
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
USER node
EXPOSE 5500
CMD ["node", "dist/server.js"]

# The frontend, fetched from its own repo (public) at FRONTEND_REF: a branch,
# a tag or a commit. Built as ../frontend/Dockerfile builds it.
FROM node:24-slim AS frontend
ARG FRONTEND_REPO=baobui166/disasterwatch-frontend
ARG FRONTEND_REF=main
ADD https://github.com/${FRONTEND_REPO}/archive/${FRONTEND_REF}.tar.gz /tmp/frontend.tar.gz
WORKDIR /app
RUN tar -xzf /tmp/frontend.tar.gz --strip-components=1 && rm /tmp/frontend.tar.gz
RUN npm ci
# A path: the API is this same server.
ENV VITE_API_URL=/api/v1
# Optional keyed basemap. Empty: Esri's public tiles. An empty labels URL would
# mean "no labels layer" (src/shared/config/env.ts), so it is dropped.
ARG VITE_BASEMAP_URL
ARG VITE_BASEMAP_LABELS_URL
RUN if [ -z "$VITE_BASEMAP_LABELS_URL" ]; then unset VITE_BASEMAP_LABELS_URL; fi; \
    npm run build

FROM api AS render
COPY --from=frontend /app/dist ./public
ENV FRONTEND_DIR=/app/public
