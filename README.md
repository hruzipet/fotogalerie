# Rodinná Fotogalerie (Google Drive + Kubernetes)

Mobilní webová fotogalerie s rychlými náhledy, časovou osou, tříděním podle složek z Google Drive, rodinnými alby, sdílením přes odkazy s PINem, stahováním do ZIPu a přípravou na AI vyhledávání.

## Lokální spuštění (ukázkový režim i Drive)

```bash
cp .env.example .env
npm install
npm run dev
```

Aplikace běží na `http://localhost:3000`. Pokud nejsou vyplněny proměnné pro Google Drive, automaticky se spustí ukázkový režim se vzorovými rodinnými fotkami.

## Nasazení do Kubernetes

1. Vytvoř secret z šablony `k8s/secret.yaml.example` (doplň Google OAuth údaje a ID kořenové složky na Drive).
2. Sestav image `docker buildx build --platform linux/amd64 -t ghcr.io/hruzipet/fotogalerie:latest --push .` (nebo uprav `k8s/deployment.yaml`).
3. Aplikuj manifesty:

```bash
kubectl apply -f k8s/namespace.yaml
kubectl apply -f k8s/pvc.yaml
kubectl apply -f k8s/secret.yaml
kubectl apply -f k8s/deployment.yaml
kubectl apply -f k8s/service.yaml
kubectl apply -f k8s/ingress.yaml
```
