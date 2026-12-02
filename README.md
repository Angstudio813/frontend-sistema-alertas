# FrontendSistemaAlertas

Frontend del sistema de alertas **PonteAlerta Piura**, generado con [Angular CLI](https://github.com/angular/angular-cli) 20.3.8 (Angular 20, standalone components + signals).

## Requisitos

- **Node.js 22** (requerido). Con nvm:

```bash
nvm install 22
nvm use 22
```

- Dependencias:

```bash
npm install
```

## Servidor de desarrollo

```bash
npm start
```

Abrir `http://localhost:4200/`. La aplicación recarga automáticamente al modificar los archivos.

## Rutas

| Ruta | Vista |
| --- | --- |
| `/` | Redirige a `/feed` |
| `/feed` | Feed de alertas y noticias |
| `/alertas/:id` | Detalle de una alerta |
| `/mapa` | Mapa de emergencias |
| `/monitoreo` | Clima, pronóstico y sismos |
| `/voluntariado` | Voluntariado y donaciones |
| `/soporte` | Mesa de ayuda y tickets |
| `/admin/tickets` | Bandeja ITSM para ADMIN |
| `/admin/metrics` | Monitoreo del servidor y APIs (separado de la gestión de tickets) para ADMIN |
| `/admin/recursos` | Stock, albergues, vías, zonas y voluntarios para ADMIN |
| `/voluntario` | Panel de voluntario (próximamente) |
| `/perfil` | Perfil del usuario |
| `/acerca-de` | Información del proyecto |
| `/login` | Inicio de sesión |
| `/register` | Registro de usuario |

## Endpoints esperados

Configura las URLs por dominio en `src/environments/environment.ts`, dentro de `services`.
En desarrollo, los dominios implementados apuntan a `http://localhost:3000`; clima y sismos quedan preparados para `3001` y `3002`.

| Método | Endpoint | Uso |
| ------ | -------- | --- |
| POST | `/auth/login` | Iniciar sesión y devolver `accessToken` y `user` |
| POST | `/auth/logout` | Cerrar sesión |
| POST | `/auth/refresh` | Renovar token |
| POST | `/auth/forgot-password` | Solicitar recuperación |
| GET | `/alerts` | Listar alertas; acepta `search` |
| GET | `/alerts/:id` | Consultar una alerta |
| GET | `/map/shelters` | Listar albergues |
| GET | `/map/blocked-roads` | Listar vías bloqueadas |
| GET | `/map/flood-zones` | Listar zonas de inundación |
| POST | `/incidents` | Reportar una incidencia |
| POST | `/volunteers` | Registrar voluntario |
| GET | `/resources/stock` | Consultar inventario |
| GET | `/resources/goals` | Consultar metas de donación |
| GET | `/users/me` | Consultar perfil autenticado |
| PATCH | `/users/me` | Actualizar perfil autenticado |
| POST | `/auth/register` | Registro con Keycloak |
| POST | `/auth/refresh` | Renovar token |
| POST | `/auth/logout` | Cerrar sesión |
| POST | `/auth/forgot-password` | Recuperar contraseña |
| POST | `/volunteers` | Registrar voluntario |
| GET | `/tickets/catalog` | Catálogo ITSM |
| POST | `/tickets` | Crear ticket |
| GET | `/tickets/track/:code` | Consultar ticket |
| GET | `/tickets/me` | Mis tickets |
| GET | `/tickets` | Bandeja ADMIN |
| PATCH | `/tickets/:id` | Actualizar ticket |
| GET | `/tickets/metrics` | KPIs de soporte |
| GET | `/metrics/summary` | Monitoreo de servidor/APIs + tickets + operación (ADMIN) |
| GET | `/weather/*`, `/earthquakes/*` | Monitoreo |

Las rutas protegidas reciben `Authorization: Bearer <accessToken>` automáticamente.

El servicio `MonitoreoService` ya está preparado para:

| Método | Endpoint | Microservicio |
| --- | --- | --- |
| GET | `/weather/current?latitude=&longitude=` | Clima |
| GET | `/weather/forecast?latitude=&longitude=` | Clima |
| GET | `/earthquakes/recent` | Sismos |
| GET | `/earthquakes/risk-prediction?zone=` | Predicción sísmica |

Estos cuatro endpoints son contratos futuros: todavía no existen en el backend local.
La autenticación usa el backend real (`useMockAuth: false`). Credenciales temporales: `usuario@correo.com` / `contraseña`.

## Compilación

```bash
npm run build
```

Los artefactos se generan en `dist/`. La build de producción usa
`src/environments/environment.prod.ts`; cambia `API_URL` por la URL pública del
backend antes de desplegar.

## Generar código (scaffolding)

Angular CLI incluye herramientas de scaffolding. Para generar un componente:

```bash
ng generate component nombre-componente
```

Otras generaciones útiles:

```bash
ng generate service core/services/nombre
ng generate interface models/nombre
ng generate directive shared/directives/nombre
ng generate pipe shared/pipes/nombre
```

Para la lista completa de schematics (componentes, servicios, guards, interceptors, etc.):

```bash
ng generate --help
```

Sugerencia: los componentes reutilizables van en `src/app/shared/components/` y las pantallas en `src/app/features/`.

## Tests unitarios

```bash
npm test
```

Ejecutados con [Karma](https://karma-runner.github.io) y Jasmine (headless): `npx ng test --watch=false --browsers=ChromeHeadless`.

## Tests end-to-end

El proyecto no incluye un framework e2e por defecto. Para agregarlo, Angular CLI ofrece `ng e2e` una vez configurado un framework como Cypress o Playwright.

## Estructura

```
src/app/
├── shared/components/    # componentes reutilizables (bottom-nav, topbar)
├── features/             # una carpeta por pantalla
├── environments/         # claves públicas de cliente
stitch/                   # HTML de referencia extraído de Stitch (MCP)
```

Para más detalle sobre las prácticas del proyecto, ver las skills en `.agents/skills/`.

## Recursos

- [Angular CLI Overview and Command Reference](https://angular.dev/tools/cli)
