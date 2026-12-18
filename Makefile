# FlashGate v2.0 — Developer & CI Commands

.PHONY: up down logs migrate test-backend lint-frontend build clean seed-load-test load-test load-test-ci verify-oversell frontend-dev frontend-build

up: ## Start the full stack
	docker compose up -d --build

down: ## Stop all containers
	docker compose down

logs: ## Tail logs from all services
	docker compose logs -f

migrate: ## Run Alembic migrations via migrator container
	docker compose run --rm migrator

test-backend: ## Run backend pytest suite
	cd backend && pytest -v

lint-frontend: ## Run frontend ESLint and TypeScript type-check
	cd frontend && npm run lint && npx tsc --noEmit

build: ## Build all Docker images without starting
	docker compose build

clean: ## Remove all containers, volumes, and networks
	docker compose down -v --remove-orphans

seed-load-test: ## Create a 500-ticket load test event
	bash ./k6/setup-load-test.sh 500

load-test: ## Run the concurrency gate (10k VUs)
	k6 run --vus 10000 --duration 90s k6/concurrency-gate.js

load-test-ci: ## Lighter version for CI (1k VUs)
	k6 run --vus 1000 --duration 60s k6/concurrency-gate.js

verify-oversell: ## Verify zero-oversell guarantee after a load test
	bash ./k6/verify-zero-oversell.sh

frontend-dev: ## Run frontend in dev mode (outside Docker)
	cd frontend && npm run dev

frontend-build: ## Production build of frontend
	cd frontend && npm run build
