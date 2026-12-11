# 🍕 Alcipizza · Sistema de comidas rápidas

Aplicación web para el local **Alcipizza** (Güepsa, Santander, Colombia): menú en línea para clientes, pedidos por mesera, cocina con inventario y reportes, y un panel de desarrollador para la suscripción anual.

**En producción:** https://alcipizza.com · ingreso del personal: https://alcipizza.com/personal

## Estructura

| Carpeta | Para qué sirve |
|---|---|
| `client/` | Interfaz en React (Vite). Se compila a archivos estáticos. |
| `php-api/` | API en PHP 8.2+ sin dependencias: lo que corre en Hostinger. |
| `server/` | Migraciones y datos iniciales de la base (knex) y las pruebas de la API. |
| `docs/API.md` | Contrato de la API. |
| `docs/DESPLIEGUE.md` | **Manual de despliegue en Hostinger.** |
| `docker-compose.yml` | MariaDB 11.8 local para desarrollo (la misma versión mayor que producción) (puerto 3310). |

## Desarrollo local

```sh
docker compose up -d                                   # base MariaDB en Docker
cd server && npm install && npm run migrate && npm run seed
php -d post_max_size=16M -S 127.0.0.1:8080 -t php-api/public php-api/public/dev-router.php   # API (usa php-api/.env)
cd client && npm install && npm run dev                                  # http://localhost:5173
```

## Correr todo en Docker

Levanta MariaDB, las migraciones, la API en PHP y la interfaz (Vite con recarga en caliente) con un solo comando:

```sh
docker compose up -d --build   # primera vez (después basta "docker compose up -d")
docker compose stop            # apaga todo; los datos quedan en el volumen mariadbdata
```

| Servicio | URL / puerto |
| --- | --- |
| Interfaz (web) | http://localhost:5180 (usa `/api` hacia la API) |
| API PHP | http://localhost:8180/api/health |
| MariaDB | 127.0.0.1:3310 |

- `migrar` crea las tablas y los datos iniciales (es idempotente) y termina solo. En una base vacía crea los usuarios `dev`, `admin` y `ana` con las claves de desarrollo definidas en `docker-compose.yml`; si la base ya tiene usuarios, no los toca.
- Los puertos se pueden cambiar con `WEB_PORT`, `API_PORT` y `MARIADB_PORT`.
- Nada arranca automáticamente al iniciar Docker Desktop: todos los servicios tienen `restart: "no"`, así que hay que encenderlos con `docker compose up -d`.

### Pruebas en Docker (sin instalar PHP ni Node en el equipo)

Las pruebas viven en el perfil `pruebas`, así que `docker compose up -d` sigue levantando solo la aplicación. Cada comando levanta MariaDB si hace falta, crea las bases de pruebas (`alcipizza_test` y `alcipizza_test_d`) y las reconstruye; los `node_modules` quedan en volúmenes de Docker, nunca en tu carpeta de Windows.

```sh
docker compose --profile pruebas run --rm pruebas-api       # API (server/, vitest): unos 8-9 minutos
docker compose --profile pruebas run --rm pruebas-cliente   # React (client/, vitest)
docker compose --profile pruebas run --rm pruebas-e2e       # E2E (Playwright + Chromium)
```

- Córrelas una tras otra, no al mismo tiempo: comparten la base de pruebas y la reconstruyen.
- La primera vez se construye la imagen `alcipizza-pruebas` (Node 22 + PHP 8.2 + Chromium); tarda unos minutos.
- Al terminar, `docker compose stop` apaga MariaDB.

## Pruebas

```sh
cd server && npm test           # API PHP contra MariaDB (Docker)
cd client && npm test           # interfaz
cd client && npm run e2e        # extremo a extremo contra la API PHP
```

## Despliegue

```sh
node php-api/scripts/build-deploy.mjs    # genera deploy/ (public_html, alcipizza-api, sql)
```

Luego sigue los pasos de [`docs/DESPLIEGUE.md`](docs/DESPLIEGUE.md).

## Roles

- **Cliente:** ve el menú, personaliza su plato, hace el pedido y ve su propia tirilla.
- **Mesera:** toma pedidos por mesa o domicilio y cobra.
- **Cocina (administración):** pedidos, inventario, comidas y extras, reportes, personal y ajustes.
- **Desarrollador:** suscripción anual y accesos de cocina y meseras.

## Soporte técnico

ING. José Luis Ariza

---

© 2026 **ING. JOSÉ LUIS ARIZA**. Todos los derechos reservados.
