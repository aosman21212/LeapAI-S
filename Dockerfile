# Package uses prebuilt JS. No npm credentials or source checkout required.
ARG NODE_IMAGE=node:24-bookworm-slim
FROM ${NODE_IMAGE}
WORKDIR /opt/leapai
ENV NODE_ENV=production LEAP_QA_MODE=company LEAP_QA_CONTAINER=1 LEAP_QA_HOST=0.0.0.0 LEAP_QA_PORT=8787 LEAP_QA_STORAGE=mongodb
COPY --chown=node:node start.mjs server.mjs api.mjs store.mjs storage-path.mjs mongo-driver.cjs mongo-store.mjs mongo-target.mjs login-store.mjs redis-driver.cjs auth.mjs oauth.mjs mailer.mjs notify.mjs mail-driver.cjs claude.mjs claude-driver.cjs ./
COPY --chown=node:node public ./public
COPY --chown=node:node licenses ./licenses
COPY --chown=node:node tools/backup.mjs tools/mongo-backup.mjs ./tools/
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 CMD ["node","-e","fetch('http://127.0.0.1:8787/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "start.mjs"]
