FROM node:20-alpine
WORKDIR /app
COPY package.json ./
COPY environment/ ./environment/
COPY solution/ ./solution/
COPY tests/ ./tests/
COPY task.md README.md MILESTONES.md DEPENDENCIES.md CHECKPOINTS.md SOURCES.md LICENSE.md trial_log.md anti_cheat_audit.md uniqueness.json uniqueness.sha256 ./
ENV HARBOR_DATA_DIR=/app/environment/data
ENV HARBOR_STATE_DIR=/tmp/harbor-07865-state
CMD ["npm", "test"]
