FROM node:24-alpine AS build

WORKDIR /app

# Install build dependencies for better-sqlite3
RUN apk add --no-cache python3 make g++

COPY package.json package-lock.json ./

RUN npm ci

COPY . .

# Build the SvelteKit app
RUN npm run build

# Copy migration files and script for runtime
RUN cp -r /app/drizzle /app/build/drizzle
RUN cp /app/migrate.js /app/build/migrate.js

# Keep only runtime dependencies for the final image.
RUN npm prune --omit=dev && npm cache clean --force

FROM node:24-alpine

WORKDIR /app

# Native production dependencies need the C++ runtime on Alpine.
RUN apk add --no-cache libstdc++

COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/build ./build
COPY --from=build /app/server.js ./server.js
COPY --from=build /app/entrypoint.sh ./entrypoint.sh

RUN chmod +x entrypoint.sh

EXPOSE 3000

ENV NODE_ENV=production
ENV PORT=3000

ENTRYPOINT ["/app/entrypoint.sh"]
CMD ["node", "server.js"]