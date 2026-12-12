FROM node:24-alpine AS base

WORKDIR /app

RUN apk add --no-cache openssl


FROM base AS build

COPY package.json package-lock.json ./

RUN npm ci --ignore-scripts

COPY . .

RUN npx prisma generate
RUN npm run build


FROM build AS migrate

USER node

CMD ["./node_modules/.bin/prisma", "migrate", "deploy"]


FROM build AS production-dependencies

RUN npm prune --omit=dev --ignore-scripts


FROM base AS runtime

ENV NODE_ENV=production
ENV PORT=3000

COPY --from=production-dependencies --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/package.json ./package.json
COPY --from=build --chown=node:node /app/dist ./dist

USER node

EXPOSE 3000

CMD ["node", "dist/main.js"]
