# Image sistem HRD saja (apps/hrd), tanpa bagian haloK@MPUS lain. Berjalan sebagai pengguna biasa, bukan root.
ARG NODE_IMAGE=node:22-bookworm-slim
FROM ${NODE_IMAGE}
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/hrd/package.json apps/hrd/
RUN corepack enable && pnpm install --frozen-lockfile --prod --filter @hk/hrd && rm -rf /root/.cache /root/.local/share/pnpm
COPY apps/hrd/src apps/hrd/src
COPY apps/hrd/public apps/hrd/public
RUN mkdir /data && chown node:node /data && chmod 700 /data
WORKDIR /app/apps/hrd
ENV NODE_ENV=production HRD_HOST=0.0.0.0 HRD_DB_PATH=/data/hrd.sqlite NODE_NO_WARNINGS=1
USER node
VOLUME /data
EXPOSE 4200
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=4 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:4200/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "--import", "tsx", "src/server.ts"]
