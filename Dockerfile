# Bouwt de Atlas-server met het webscherm erin, voor ZimaOS.

# Het kleine Nederlandse spraakmodel voor "Hey Atlas" (Vosk, Apache-2.0). Het apparaat dat luistert haalt het één keer op;
# het draait daar, niet op de server. Vast op versie en controlesom, zodat er niets anders binnenkomt.
FROM alpine:3.20 AS wekwoord
ARG VOSK_MODEL=vosk-model-small-nl-0.22
ARG VOSK_SHA256=039811c3b829de64e4f123a9f684a53784005b212a346ac0b899dc7efce2ed0a
RUN wget -q -O /tmp/model.zip "https://alphacephei.com/vosk/models/${VOSK_MODEL}.zip" \
 && echo "${VOSK_SHA256}  /tmp/model.zip" | sha256sum -c - \
 && cd /tmp && unzip -q model.zip && mv "${VOSK_MODEL}" model \
 && tar czf /vosk-nl.tar.gz model && rm -rf /tmp/model /tmp/model.zip

FROM node:22-alpine AS bouw
WORKDIR /app
COPY package.json package-lock.json ./
COPY web/package.json web/
COPY server/package.json server/
RUN npm ci --no-audit --no-fund
COPY web web
COPY server server
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=8790 WEB_DIR=/app/web/dist DATA_DIR=/app/data
COPY package.json package-lock.json ./
COPY web/package.json web/
COPY server/package.json server/
RUN npm ci --omit=dev --workspace server --no-audit --no-fund && npm cache clean --force
COPY --from=bouw /app/server/dist server/dist
COPY --from=bouw /app/web/dist web/dist
COPY --from=wekwoord /vosk-nl.tar.gz web/dist/spraak/vosk-nl.tar.gz
# Koppelingen en instellingen; in compose een eigen volume zodat ze updates overleven.
RUN mkdir -p /app/data && chown node:node /app/data
ARG ATLAS_VERSION=dev
ENV ATLAS_VERSION=$ATLAS_VERSION
EXPOSE 8790
USER node
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:8790/api/health || exit 1
CMD ["node", "server/dist/index.js"]
