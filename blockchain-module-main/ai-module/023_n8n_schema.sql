-- n8n (deploy/n8n-render) keeps its workflows, credentials and run history
-- in this same Neon database, in a schema of its own, so they survive
-- Render's restarts. n8n doesn't create the schema itself.
CREATE SCHEMA IF NOT EXISTS n8n
