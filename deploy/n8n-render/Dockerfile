# n8n for NEXUS ERP on Render's free tier. Build context: the repo root.
# See deploy/n8n-render/README.md.
# Docker Hub, not docker.n8n.io: that registry answers Render's builders
# with 429 Too Many Requests.
FROM n8nio/n8n:1.123.105

USER root
COPY blockchain-module-main/n8n-workflows/*.workflow.json /opt/nexus/src/
COPY deploy/n8n-render/to-relay.mjs deploy/n8n-render/start.sh /opt/nexus/
RUN node /opt/nexus/to-relay.mjs /opt/nexus/src /opt/nexus/workflows \
 && chmod 755 /opt/nexus/start.sh \
 && chown -R node:node /opt/nexus
USER node

ENTRYPOINT ["tini", "--", "/opt/nexus/start.sh"]
