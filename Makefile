.PHONY: dev dev-client dev-server docker-up docker-down setup

# Quick start: run both client and server in dev mode
dev:
	@echo "Starting server and client in parallel..."
	@make dev-server & make dev-client

dev-client:
	cd client && npm run dev

dev-server:
	cd server && uvicorn main:app --reload --port 8000

# Docker
docker-up:
	docker compose up --build

docker-down:
	docker compose down

# Setup: install all dependencies
setup:
	cd client && npm install
	cd server && pip install -r requirements.txt
	@echo ""
	@echo "Setup complete! Run 'make dev' to start development."

# Download MediaPipe model for server-side UV computation (optional)
download-models:
	mkdir -p server/models
	curl -L -o server/models/face_landmarker.task \
		"https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task"
	@echo "Models downloaded."
