# The Continuum app: the engine (src/) and the app server (app/), no other dependencies.
# Build from the repository's root: docker build -f app/Dockerfile -t continuum .
FROM node:22-alpine
WORKDIR /continuum
COPY package.json ./
COPY src ./src
COPY app ./app
RUN mkdir -p /data && chown node:node /data
ENV NODE_ENV=production PORT=8130 CONTINUUM_DB=/data/continuum.sqlite
VOLUME /data
EXPOSE 8130
USER node
CMD ["node", "--no-warnings=ExperimentalWarning", "app/server.mjs"]
