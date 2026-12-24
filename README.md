# Jōyō 常用 — japonés mínimo

Aplicación web minimalista para aprender a leer los **2,136 kanji Jōyō** y vocabulario compuesto en japonés, con repetición espaciada FSRS y un juego de 60 segundos con respuestas en romaji. La interfaz está en español.

No hay monedas, vidas, avatares, rankings, animaciones ni librerías de estado o de UI: solo las pantallas necesarias para estudiar y repasar. El código de estilo vive en un único `app/globals.css`.

> Estado de verificación: el flujo local se probó de extremo a extremo en WSL2 Ubuntu con Docker (registro, inicio de sesión, tarjetas, partida, resumen, progreso, kana, cierre de sesión y recuperación de contraseña con Mailpit). El despliegue en AWS y el inicio de sesión real con Google **no** se han ejecutado; las instrucciones siguientes son la configuración lista para hacerlo.

---

## Índice

- [Qué incluye](#qué-incluye)
- [Stack](#stack)
- [Inicio rápido local](#inicio-rápido-local)
- [Reglas de aprendizaje y del juego](#reglas-de-aprendizaje-y-del-juego)
- [Cuentas, sesión y seguridad](#cuentas-sesión-y-seguridad)
- [Tests y comprobaciones](#tests-y-comprobaciones)
- [Catálogo: fuentes, licencias y reconstrucción](#catálogo-fuentes-licencias-y-reconstrucción)
- [Importar etiquetas de Final Fantasy VI](#importar-etiquetas-de-final-fantasy-vi)
- [Google OAuth](#google-oauth)
- [Desplegar en AWS Amplify Gen 3 y GitHub](#desplegar-en-aws-amplify-gen-3-y-github)
- [Plan gratuito, cuotas y pausas](#plan-gratuito-cuotas-y-pausas)
- [Estructura del proyecto](#estructura-del-proyecto)
- [Limitaciones conocidas](#limitaciones-conocidas)

---

## Qué incluye

- **Inicio (`/`)**: las dos actividades diarias, **Repaso** y **Aprender nuevos**, más un resumen del progreso general. Si no hay nada pendiente para hoy, lo dice y recomienda aprender kanji nuevos o hacer repaso libre.
- **Aprender nuevos (`/estudiar`)**: elige 5 (por defecto) o 10 kanji sin estudiar, ordenados por nivel JLPT orientativo y frecuencia. Antes de jugar muestra todas las tarjetas juntas en una página vertical: kanji grande, romaji principal destacado, lecturas secundarias, significado en español, 2–3 compuestos de ejemplo cuando existen y un botón pequeño de pronunciación. Después se juega una partida con esos kanji.
- **Juego (`/jugar`)**: mientras se juega solo se ve el temporizador, el kanji/palabra/kana, la entrada en romaji y el resultado inmediato. Empieza en 60 s; cada acierto suma 5 s y cada fallo resta 3 s (mínimo 0). Termina al llegar a 0. Nunca repite el mismo elemento de forma consecutiva; los elementos pueden volver a aparecer más tarde. La URL es recargable.
- **Resumen (`/resumen`)**: resultado de la última partida, elementos fallados para reforzar, progreso general y enlaces para seguir.
- **Progreso (`/progreso`)**: estados por elemento (Pendiente, En aprendizaje, En revisión, Estable), próximos 10 repasos, últimas 10 partidas completadas e intentos recientes.
- **Kana (`/kana`)**: módulo independiente de hiragana y katakana (104 de cada uno), con resumen propio, práctica por grupos (todos, seion, dakuten, handakuten, yōon) y tablas de referencia. Sin animaciones de trazo. Su progreso no se mezcla con kanji ni vocabulario.
- **Cuentas**: registro con nombre, correo y contraseña repetida; inicio de sesión; recuperación y restablecimiento de contraseña; botón de Google con instrucciones en línea cuando no está configurado. Sin invitado: todas las pantallas de estudio/juego requieren sesión.

## Stack

- Node.js 24+ y npm.
- Next.js 16.5.3 (App Router, Turbopack), React 19, TypeScript.
- AWS Amplify Gen 3: `amplify.jsonc`, migraciones SQL versionadas en `migrations/`, PostgreSQL 17 gestionado, autenticación gestionada y Data API. No hay servidor Express, DynamoDB, Redis, EC2 ni funciones Lambda propias.
- Clientes oficiales `@aws-amplifygen3/backend-client-js` 1.0.0 y `@aws-amplifygen3/auth-js` 1.0.0. El backend se crea de forma perezosa en el navegador; el catálogo se importa estáticamente desde `data/catalog/catalog.json`.
- `ts-fsrs` 6.0.1 para la programación FSRS. Sin librerías de estado, animación o UI.
- Vitest 4 y PGlite (PostgreSQL en proceso) para tests de lógica e integración SQL/RLS sin nube ni Docker.

## Inicio rápido local

### Requisitos

- Node 24+ y npm.
- Para el backend local: AWS CLI v2 reciente con el subcomando `aws amplifygen3`, y Docker (o Finch) accesible. En Windows se recomienda **WSL2 Ubuntu**; PowerShell no ejecuta directamente `npm.ps1` (usa `npm.cmd`) y el backend local de Amplify está pensado para Linux/macOS/WSL.
- Conexión a Internet la primera vez: se descarga la imagen local de Amplify (~1.1 GB) y la de Mailpit, y Next descarga su binario SWC en WSL.

### Arrancar

Desde la raíz del proyecto (donde está `amplify.jsonc`), en WSL/Linux/macOS:

```bash
npm ci
aws amplifygen3 local run
```

En Windows con el proyecto en `C:\Users\<tú>\Desktop\Juego_japo`:

```bash
wsl
cd /mnt/c/Users/<tú>/Desktop/Juego_japo
npm ci
aws amplifygen3 local run
```

`local run` crea `amplify.local.json` y las credenciales locales (ignorados por Git), inicia el contenedor local, aplica las migraciones pendientes de `migrations/`, arranca el servidor Next en primer plano y le pasa `AMPLIFY_BACKEND_URL` y `AMPLIFY_BACKEND_PUBLISHABLE_KEY`. La primera vez puede tardar varios minutos.

Salida esperada (los puertos son los locales por defecto):

| Servicio | Dirección |
| --- | --- |
| Aplicación Next | <http://localhost:3000> |
| Backend / Data API | `http://localhost:3001` (clave publicable local `hpk_v1.local`) |
| Consola local de Amplify | <http://localhost:54323> |
| Correo local (Mailpit) | <http://localhost:8025> |

- Abre <http://localhost:3000/registro>, crea una cuenta y entra. Con la configuración por defecto (`requireEmailVerification` no está activado) el registro inicia sesión al momento.
- Los correos de autenticación (por ejemplo, el enlace para restablecer contraseña) no salen a Internet: se capturan en Mailpit. En `/recuperar` escribe el correo de la cuenta, abre Mailpit, pulsa el enlace y el backend redirige a `/restablecer?token=…` para elegir la nueva contraseña (mínimo 8 caracteres).
- Comandos útiles: `aws amplifygen3 local status`, `aws amplifygen3 local logs`, `aws amplifygen3 local stop` (detiene el backend sin borrar datos), `aws amplifygen3 local reset` (borra los datos locales y vuelve a aplicar migraciones), `aws amplifygen3 local destroy` (elimina el stack y los datos locales). Ctrl+C detiene el servidor Next; el backend sigue en marcha hasta `local stop`.
- Si falta la configuración, las pantallas muestran un aviso de backend no configurado; no se llama a la API.
- **No ejecutes `aws amplifygen3 local init` en este repo**: reescribe `amplify.jsonc` y puede perder ajustes. El proyecto ya está inicializado.
- No ejecutes `npm run dev` a secas si quieres backend: sin `local run` no existirán las variables `AMPLIFY_BACKEND_URL`/`AMPLIFY_BACKEND_PUBLISHABLE_KEY` (el `npm run build` sí funciona sin ellas).

### Notas y problemas frecuentes del backend local

- **`amplify.jsonc` debe ser JSON estricto, sin comentarios.** El backend local rechaza comentarios dentro de `backend.auth` (el error visible es `failed to snapshot the auth config at launch: … not a valid JSONC auth config`). Por eso `amplify.jsonc` no lleva comentarios; toda la documentación y el ejemplo de Google están en este README. Un test comprueba que siga siendo JSON válido.
- Tras editar `amplify.jsonc` o crear/editar `.secrets/client_secrets.env`, detén y vuelve a ejecutar `aws amplifygen3 local run`.
- La autenticación local emite sus tablas propias en el esquema `auth`; no las crees ni las modifiques en `migrations/`.
- Si el puerto 3000 está ocupado, `local run` falla al arrancar Next; libera el puerto y repite.

## Reglas de aprendizaje y del juego

### Respuestas en romaji

La validación está en `lib/romaji.ts` y las variantes aceptadas por elemento se guardan en `accepted_romaji` (también en PostgreSQL).

- Se normaliza con NFKC, se recortan espacios exteriores, no se distingue mayúsculas/minúsculas y se ignoran apóstrofos tipográficos.
- Se aceptan macrones (`suiyōbi`), estilo wāpuro con `ou`/`oo` (`suiyoubi`) y vocales dobles (`suiyoobi`): para 水曜日 las tres formas son válidas, igual que `mizu` o `sui` para 水. Las vocales nunca se eliminan: `suyōbi` **no** es válida.
- `m` silábica ante `b`, `p`, `m` equivale a `n` (`shimbun` = `shinbun`).
- Un kanji suelto acepta cualquier lectura on/kun registrada (y sus variantes); por ejemplo 水 acepta `mizu` (principal) y `sui` (secundaria). Una palabra compuesta valida **solo la lectura de esa palabra**, no las lecturas de sus kanji por separado (水曜日 no acepta `mizu` ni `sui`). Los kana se validan igual.
- Las formas con macro son la escritura principal mostrada; `romajiVariants` solo conserva variantes que normalizan igual que la forma con macro (lecturas raras como じょおう → `jōu`/`joou` no ganan variantes artificiales).

### Temporizador

`lib/timer.ts`: 60 s iniciales; acierto `+5 s`; fallo `−3 s`; el tiempo se fija en un deadline absoluto y nunca baja de 0; la partida termina cuando el tiempo restante llega a 0. El tick se actualiza cada 100 ms y el resultado se muestra al menos 700 ms antes de pasar al siguiente elemento. El resumen usa el tiempo real transcurrido.

### FSRS

`lib/fsrs.ts` usa `ts-fsrs` 6 con los pesos por defecto y **sin fuzz** (`enable_fuzz: false`). Hay un estado FSRS independiente por usuario y elemento: kanji (`kanji:<id>`), vocabulario (`vocab:<id>`) y kana (`kana:<script>:<id>`).

- **Todos los intentos se registran** en `review_logs` (incluido lo escrito, si fue correcto, tiempo de respuesta, etc.).
- El estado FSRS se actualiza **como máximo una vez por elemento y sesión**, con la primera respuesta: incorrecta = `Again` (1), correcta = `Good` (3). Los intentos posteriores del mismo elemento en la misma partida se registran con `counted_for_fsrs = false` y no cambian el estado.
- Se persisten `due`, `stability`, `difficulty`, `elapsed_days`, `scheduled_days`, `learning_steps`, `reps`, `lapses`, `state`, `last_review`, contadores de aciertos/fallos y el último tiempo de respuesta.
- **Estados derivados** (`lib/progress.ts`), nunca de un número fijo de aciertos: sin fila o `New` → Pendiente; `Learning` o `Relearning` → En aprendizaje; `Review` con intervalo programado < 21 días → En revisión; `Review` con intervalo ≥ 21 días → Estable.
- Repaso incluye kanji y vocabulario con `due <= ahora`; el repaso libre incluye todo lo ya visto; Aprender nuevos usa kanji sin fila de progreso.

## Cuentas, sesión y seguridad

- La autenticación es la gestionada por Amplify Gen 3 (Better Auth): el cliente oficial llama a `signUp.email`, `signIn.email`, `signIn.social`, `requestPasswordReset`, `resetPassword`, `getSession` y `signOut`. La aplicación no almacena contraseñas ni implementa su propia autenticación.
- Configuración actual en `amplify.jsonc`: `emailAndPassword` activado con longitud mínima 8, sesión de 7 días (`604800` s). Google está desactivado hasta que se añada el proveedor y su secreto (ver [Google OAuth](#google-oauth)).
- `RequireAuth` redirige a `/entrar` si no hay sesión; el botón de Google siempre está visible y, si el backend no lo tiene configurado, muestra instrucciones en línea.
- **Aislamiento por usuario**: todas las tablas tienen RLS. Las tablas de catálogo (`kanji`, `vocabulary`, `kanji_vocabulary`, `kanji_tags`, `kana`) solo tienen `SELECT` para `anon`/`authenticated` y políticas de lectura; no se pueden escribir desde el cliente. Las tablas de usuario (`game_sessions`, `user_progress`, `review_logs`) solo tienen permisos para `authenticated`; sus columnas `user_id` tienen `default auth.uid()` y las políticas comprueban `auth.uid() = user_id`. El cliente nunca envía un `user_id`.
- La función `public.record_attempt(...)` es `SECURITY INVOKER`, fija `search_path = ''`, exige sesión propietaria de la partida y aplica la regla de “como máximo un intento contado por elemento y sesión” con un índice único parcial (`review_logs_counted_once_idx`). Un `CHECK` garantiza que solo los intentos contados llevan `rating`.
- La clave publicable (`hpk_v1.local` en local) es pública por diseño: solo identifica al backend y concede el rol `anon`; no es un secreto.

## Tests y comprobaciones

```bash
npm run typecheck     # TypeScript
npm test              # Vitest: lógica + integración PGlite
npm run data:verify   # valida el catálogo generado y su migración
npm run build         # build de producción de Next.js (sin backend)
```

- `tests/romaji.test.ts`: lecturas on/kun, compuestos con lectura propia, macrones, wāpuro, vocales dobles, `m`/`n`, mayúsculas/espacios, rechazo de vocales omitidas.
- `tests/catalog.test.ts`: exactamente 2,136 kanji únicos, 5,058 palabras, 208 kana, enlaces, variantes aceptadas coherentes, ejemplos y etiquetas.
- `tests/fsrs.test.ts`, `tests/progress.test.ts`, `tests/timer.test.ts`, `tests/game.test.ts` y `tests/catalog.test.ts`: FSRS, estados derivados, temporizador (+5/−3/0), selección sin repetición consecutiva, elección y orden de kanji nuevos, y pool de kana independiente.
- `tests/ffvi-import.test.ts` y `tests/config.test.ts`: validación de JSON/CSV, CLI, procedencia obligatoria y `amplify.jsonc` estricto.
- `tests/db.test.ts` y `tests/persistence.test.ts`: aplican las migraciones reales en PGlite e prueban RLS, aislamiento entre dos usuarios, `auth.uid()`, contado único por sesión, registro de todos los intentos, ronda completa de instantáneas FSRS, SQL de etiquetas FFVI y persistencia en disco al reabrir la base.

Los tests no llaman a AWS. La integración usa un esquema `auth` simulado en PGlite; el backend local real se verificó aparte.

## Catálogo: fuentes, licencias y reconstrucción

El catálogo generado está en `data/catalog/catalog.json` (importado estáticamente por la app), sus metadatos en `data/catalog/metadata.json`, y se siembra en PostgreSQL con `migrations/20261224000002_catalog.sql`. No se edita a mano: lo produce `scripts/build-catalog.mjs` de forma determinista y `scripts/verify-catalog.mjs` lo valida (5,883 comprobaciones; imprime el SHA-256 de la migración).

### Contenido actual

| Dato | Cantidad |
| --- | --- |
| Kanji Jōyō únicos | 2,136 |
| Palabras compuestas (vocabulario) | 5,058 |
| Enlaces kanji–palabra | 5,819 |
| Kanji con 3 ejemplos | 1,790 |
| Kanji con 2 / 1 / 0 ejemplos | 165 / 119 / 62 |
| Kana (104 hiragana + 104 katakana) | 208 |
| Etiquetas `tourism` | 81 |
| Etiquetas `final-fantasy-vi` | 0 |

Los 62 kanji sin ningún compuesto que cumpla todas las condiciones (palabra formada solo por kanji Jōyō, con glosas en español en JMdict) se muestran sin ejemplos; sus tarjetas nunca inventan palabras. La lista completa está en `metadata.json` (`coverage.missing_example_kanji`, por ejemplo 峠, 戻, 且, 凄).

### Fuentes y licencias

| Fuente | Uso en el catálogo | Licencia / procedencia |
| --- | --- | --- |
| [KANJIDIC2](https://www.edrdg.org/wiki/index.php/KANJIDIC_Project) (EDRDG) | Lecturas on/kun, grado, trazos, número de radical clásico, frecuencia KANJIDIC | CC BY-SA 4.0 (atribución EDRDG) |
| [Kanji Data — `kanji-jouyou.json`](https://github.com/davidluzgouveia/kanji-data) (David Gouveia) | Lista canónica de los 2,136 Jōyō, grado escolar y formas canónicas 剥/叱 | MIT |
| Kanji ES (`kanji-es.json` v1.2.2) | Significados en español y nivel JLPT orientativo | CC BY-SA 4.0 · Kanji ES. El archivo fue aportado al proyecto; no se dispone de URL pública verificada. Sus créditos citan KANJIDIC2, KanjiVG, JMdict, JmdictFurigana, scriptin/kanji-frequency y las listas JLPT de Jonathan Waller. Los significados son generados por IA a partir de fuentes abiertas con revisión humana por muestreo: **no** son un diccionario verificado humanamente. |
| `radicales.yaml` | Nombres y formas en español de los 214 radicales clásicos | Aportado al proyecto; la licencia no está indicada en el archivo. Verifícala antes de redistribuir. |
| [scriptin/kanji-frequency](https://github.com/scriptin/kanji-frequency) | Rangos de frecuencia Aozora, noticias y Wikipedia (`freq-aozora.csv`, `freq-news.csv`, `freq-wikipedia.csv`) | CC BY 4.0 |
| [JMdict](https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project) (EDRDG) | Compuestos formados solo por kanji Jōyō, lecturas y glosas en español (`xml:lang="spa"`); etiquetas de prioridad como señal de uso común | CC BY-SA 4.0 (atribución EDRDG) |

- Cobertura: los significados en español existen para los 2,136 kanji; hay frecuencia KANJIDIC2 para 2,039 y etiqueta JLPT orientativa para 1,964 (172 sin nivel). El JLPT se muestra como referencia, no como certificación oficial.
- **Etiqueta `tourism`**: es una selección editorial (lista `CURATED` en `scripts/build-catalog.mjs`), no una afirmación de una fuente externa. Se guarda con procedencia `editorial:tourism-vocabulary-v1`.
- **Etiqueta `final-fantasy-vi`**: el catálogo generado no contiene ninguna fila ni afirmación al respecto. Solo se añade importando una fuente verificada (ver la sección siguiente).
- **`data/raw/` no se versiona** (está en `.gitignore`): son archivos de terceros de gran tamaño y con licencias que debes respetar. Para regenerar el catálogo necesitas reconstruir esa carpeta con los nombres exactos que espera `scripts/build-catalog.mjs`: `kanjidic2.xml.gz`, `kanji-jouyou.json`, `kanji-es.json`, `radicales.yaml`, `freq-aozora.csv`, `freq-news.csv`, `freq-wikipedia.csv` y `JMdict.gz`. Después:

```bash
npm run data:build    # regenera data/catalog/* y migrations/20261224000002_catalog.sql
npm run data:verify   # 5,883 comprobaciones; debe seguir pasando
```

El catálogo y la migración ya generados sí están incluidos, así que no necesitas `data/raw/` para ejecutar la app, los tests ni el despliegue. Si redistribuyes el catálogo, cumple las licencias CC BY-SA 4.0/CC BY 4.0 (atribución y compartir igual) y aclara la licencia de `radicales.yaml` y del archivo Kanji ES.

## Importar etiquetas de Final Fantasy VI

El proyecto **no incluye datos de Final Fantasy VI** y no afirma qué kanji aparecen en el juego. Para añadirlos hace falta una fuente verificada con procedencia.

```bash
npm run ffvi:import -- --input <archivo.json|csv> [--format json|csv] [--provenance "texto"] [--dry-run]
npm run ffvi:import -- --help
```

- **JSON**: un array de objetos o `{ "entries": [...] }`; cada entrada tiene `kanji` (un único carácter Jōyō), `order` (entero positivo único, ≤ 2,147,483,647) y puede tener `provenance`.
- **CSV**: cabecera con `kanji`, `order` y opcionalmente `provenance` (en cualquier orden, sin columnas duplicadas ni desconocidas; `kanji` y `order` son obligatorios). Admite campos entrecomillados, comas, comillas dobladas, CRLF y BOM.
- Cada fila necesita una procedencia no vacía (propia o `--provenance`, máximo 500 caracteres; se rechazan caracteres de control). No se inventan fuentes. Se rechazan kanji repetidos, fuera de los 2,136 Jōyō o que no sean un solo carácter, órdenes repetidos o inválidos, y archivos sin entradas.
- Sin `--dry-run`, el comando crea una **migración nueva** `migrations/<AAAAMMDDHHMMSS>_ffvi_tags.sql` con marca UTC posterior a todas las existentes (nunca sobrescribe), con inserciones para la etiqueta `final-fantasy-vi` ordenadas por `order`. No modifica `catalog.json`, la base de datos ni migraciones previas. Revisa la procedencia y aplica las migraciones con `aws amplifygen3 local run` (o redesplegando). Reimportar un kanji ya etiquetado fallará por clave duplicada.
- Prueba el comando con los fixtures sintéticos `tests/fixtures/ffvi-synthetic.json` y `.csv` (marcados explícitamente como no reales), por ejemplo con `--dry-run`.

## Google OAuth

El botón «Continuar con Google» ya existe en `/entrar`. Mientras el proveedor no esté configurado, muestra ayuda en línea; no hay credenciales de Google incluidas.

1. **Google Cloud Console**: crea un proyecto, configura la pantalla de consentimiento OAuth (tipo External; en modo Testing añade tus cuentas de prueba) y crea un **ID de cliente OAuth 2.0 de aplicación web**. Anota el Client ID y el Client Secret.
2. **URIs de redirección autorizadas**: añade `<URL del backend>/auth/callback/google` por cada backend donde quieras entrar. No es la URL del frontend.
   - Local: `http://localhost:3001/auth/callback/google` (el backend local usa el puerto 3001).
   - AWS: la URL del backend de cada entorno; `aws amplifygen3 backend info --app japones-geemu --env preview --region us-east-2` y `aws amplifygen3 backend info --app japones-geemu --env production --region us-east-2` la muestran.
3. **`amplify.jsonc`**: añade `socialProviders` dentro de `backend.auth` con tu Client ID real y la **referencia** `${env:GOOGLE_CLIENT_SECRET}` (el secreto nunca se escribe en `amplify.jsonc`). El archivo debe seguir siendo JSON estricto, sin comentarios ni comas finales. El bloque `backend.auth` debe quedar así:

```json
"auth": {
  "appName": "Joyo - Japones",
  "emailAndPassword": {
    "enabled": true,
    "minPasswordLength": 8
  },
  "session": {
    "expiresIn": 604800
  },
  "socialProviders": {
    "google": {
      "clientId": "TU_CLIENT_ID.apps.googleusercontent.com",
      "clientSecret": "${env:GOOGLE_CLIENT_SECRET}"
    }
  }
}
```

4. **Local**: crea `.secrets/client_secrets.env` (ignorado por Git) con una línea `GOOGLE_CLIENT_SECRET=<tu secreto>` y reinicia `aws amplifygen3 local run`. Si el secreto falta o está vacío, el backend no arranca correctamente.
5. **AWS (preview y production)**: guarda el secreto como variable `BACKEND` con `--secret` en cada entorno y vuelve a desplegar. Una variable ausente, vacía o guardada sin `--secret` hace fallar el despliegue con `CONFIG_RETRIEVAL_FAILED`.

```bash
printf %s "$GOOGLE_CLIENT_SECRET" | aws amplifygen3 var set GOOGLE_CLIENT_SECRET --secret --scope BACKEND --app japones-geemu --env preview --region us-east-2
aws amplifygen3 deploy --app japones-geemu --env preview --region us-east-2
printf %s "$GOOGLE_CLIENT_SECRET" | aws amplifygen3 var set GOOGLE_CLIENT_SECRET --secret --scope BACKEND --app japones-geemu --env production --region us-east-2
aws amplifygen3 deploy --app japones-geemu --env production --region us-east-2
```

El flujo de la app es `signIn.social({ provider: 'google', callbackURL: '<origen actual>/' })`: el backend devuelve `data.url`, el navegador va a Google y, tras el callback, regresa a la raíz, donde el cliente completa la sesión. En entornos desplegados el backend usa modo token y el origen del sitio Amplify ya es de confianza; si usas un dominio propio, añade ese origen a `trustedOrigins` (consulta la documentación de autenticación de Amplify Gen 3).

## Desplegar en AWS Amplify Gen 3 y GitHub

### Configuración real de este repositorio

- **GitHub**: `https://github.com/FranciscoTom/japones_geemu` (rama `main` de producción; `develop` de desarrollo).
- **App Amplify Gen 3**: `japones-geemu` en la región **`us-east-2`**, ya creada con backend (PostgreSQL, autenticación gestionada y Data API) y conectada a GitHub.
- **Entornos**:
  - `production` → sigue la rama `main`. URL estable: `https://japones-geemu.amplify.app`.
  - `preview` → por defecto despliega **cada rama distinta de `main`** (incluida `develop`). La URL estable de preview se lee con `env get` (suele ser `https://preview-<id>--japones-geemu.amplify.app`) y solo existe una vez que se hace el primer push de `develop`.
- **Aviso importante sobre el nombre**: `amplify.jsonc` conserva el `name` original `japones-juego`, pero la app desplegada es `japones-geemu`. Por eso, en CloudShell (donde no hay `amplify.jsonc` local) añade siempre `--app japones-geemu --region us-east-2` a los comandos `aws amplifygen3`. El flujo normal por GitHub no ejecuta comandos de deploy a mano: el push a la rama ya dispara el despliegue.
- **Requisitos**: cuenta AWS con credenciales (`aws login` o `aws sso login`; comprueba con `aws sts get-caller-identity`) y AWS CLI v2 con `aws amplifygen3`. Para comprobar despliegues desde la consola no hace falta CLI. Node 24 solo es necesario para trabajar localmente.

No ejecutes `aws amplifygen3 deploy` (sin `--app`) ni `aws amplifygen3 app edit` como parte del flujo normal: la app ya está creada y conectada; esos comandos, sin `--app japones-geemu`, apuntarían a otra app.

### Despliegue en desarrollo (`develop` → `preview`)

Nada se despliega a producción sin pasar antes por desarrollo. Trabaja siempre en `develop` y prueba en la URL de preview.

1. **Verifica que estás en `develop`** (y sincronizado):

   ```bash
   git fetch origin
   git branch --show-current        # debe imprimir "develop"
   git switch develop               # si no estás en develop
   git status -sb
   ```

   Si `develop` no existiera localmente, créala la primera vez desde `main`:

   ```bash
   git switch -c develop origin/main
   ```

2. **Guarda los cambios y haz el commit** (solo los archivos implicados):

   ```bash
   git status
   git diff
   git add app/jugar/page.tsx lib/game.ts app/globals.css tests/game.test.ts tests/game-picker.test.ts tests/finish.test.ts README.md
   git commit -m "Selección por rondas sin repetición y fin manual de partida"
   ```

   Antes del commit conviene validar: `npm run typecheck`, `npm test` y `npm run build`.

3. **Sube a GitHub**:

   ```bash
   git push -u origin develop   # la primera vez (crea la rama remota)
   # git push origin develop    # las siguientes veces
   ```

4. **Verifica que Amplify detectó el cambio y desplegó preview**. El push a `develop` dispara automáticamente el despliegue de preview. Compruébalo en la consola **Amplify Gen 3 → app `japones-geemu` → entorno `preview` → Deployments** (estado `Building` → `Succeeded`, con el commit que acabas de subir), o desde CloudShell:

   ```bash
   aws amplifygen3 deployment list --app japones-geemu --env preview --region us-east-2
   aws amplifygen3 deployment get --app japones-geemu --env preview --region us-east-2 --watch
   ```

   Si el primer push todavía no ha creado la URL de preview, el `deployment get` muestra el despliegue más reciente y espera con `--watch` hasta que termine.

5. **Identifica la URL de desarrollo y prueba**:

   ```bash
   aws amplifygen3 env get --app japones-geemu --env preview --region us-east-2
   ```

   Abre la URL que aparece (el campo de URL del entorno, normalmente `https://preview-<id>--japones-geemu.amplify.app`). Si ves una pantalla antigua, prueba en modo incógnito o borra los datos del sitio antes de recargar con `Ctrl+Shift+R`.

### Despliegue en producción (`develop` → `main` → `production`)

Solo después de haber probado los cambios en la URL de preview.

1. **Integra los cambios probados de `develop` en `main`** (avance rápido; si falla, detente y no fuerces):

   ```bash
   git fetch origin
   git switch main
   git pull --ff-only origin main      # pon main al día
   git merge --ff-only origin/develop  # mueve main al commit ya probado
   ```

   Si `--ff-only` falla porque `main` tiene commits que no están en `develop`, **no hagas `--no-ff` ni fuerces**: integra primero esos cambios en `develop`, vuelve a probar en preview y reintenta.

2. **Sube a GitHub** (esto dispara el despliegue de producción):

   ```bash
   git push origin main
   ```

3. **Verifica que producción desplegó correctamente**. Consola **Amplify Gen 3 → `japones-geemu` → entorno `production` → Deployments**, o CloudShell:

   ```bash
   aws amplifygen3 deployment list --app japones-geemu --env production --region us-east-2
   aws amplifygen3 deployment get --app japones-geemu --env production --region us-east-2 --watch
   ```

   Espera a que el despliegue esté en `Succeeded` y que el commit coincida con `git rev-parse --short main`.

4. **Identifica la URL de producción**: `https://japones-geemu.amplify.app` (también se muestra con `aws amplifygen3 env get --app japones-geemu --env production --region us-east-2`).

5. **Verifica que la aplicación sigue funcionando**:

   - Backend: `curl -fsS https://japones-geemu.backend.amplify.app/health` debe devolver `{"status":"ok"}`.
   - App: abre la URL de producción (modo incógnito si ves caché antigua), entra con una cuenta de producción, juega una partida, pulsa «Terminar juego» y confirma que se guardan los resultados y el progreso en `/resumen`.

### Bases de datos y configuración por entorno

- Cada entorno de Amplify tiene su **propio backend y base de datos**, aislados entre sí. El primer despliegue de `develop` crea la rama de backend de `develop` con la base de datos **vacía** y las migraciones aplicadas desde cero; **no** copia usuarios, progreso ni partidas de producción.
- Al fusionar `develop` en `main` y hacer push, producción se reconstruye contra el backend de `production` existente y **conserva todos sus datos**; no se transfiere ningún dato de desarrollo. En estos cambios no hay migraciones nuevas, así que el esquema de producción no cambia.
- Los usuarios son independientes por entorno: una cuenta creada en preview no sirve para entrar en producción y viceversa.
- La configuración de `amplify.jsonc` se aplica por entorno en cada despliegue. Los secretos (por ejemplo `GOOGLE_CLIENT_SECRET`) y la URL de callback de Google se configuran **por separado** en `preview` y en `production`; una variable ausente en un entorno hace fallar ese despliegue con `CONFIG_RETRIEVAL_FAILED`.
- Nunca traslades valores de `.env`/secretos de un entorno a otro a mano; usa `aws amplifygen3 var set … --env <entorno>` en cada uno.

## Plan gratuito, cuotas y pausas

Resumen de la documentación de Amplify Gen 3 (consulta la página de precios y cuotas vigente antes de desplegar; las cifras pueden cambiar):

- El plan **Basic** es el plan gratuito. Con la conexión Git de arriba tienes dos entornos: `preview` y `production`.
- **Backend**: cada backend en Basic tiene hasta **100 BCU-horas al mes** entre todas sus ramas para PostgreSQL, Data API y autenticación. El backend pasa a inactivo a los 5 minutos sin tráfico y despierta en segundos sin coste mientras está inactivo (dormir no es pausa).
- **Almacenamiento**: hasta **2 GB-mes por cuenta** y **1 GB-mes por rama** en Basic.
- **Pausas automáticas**: Basic pausa el backend entero (todas las ramas, conservando los datos) si ninguna rama se ha usado durante **7 días**, si se agotan las BCU-horas del mes o si una base de datos de rama alcanza su límite de almacenamiento. Un backend pausado no sirve peticiones y un despliegue hacia él se detiene.
- **Reanudar**: `aws amplifygen3 backend resume --app japones-geemu --region us-east-2` devuelve el control de inmediato y continúa en segundo plano (tarda unos minutos; `aws amplifygen3 app get --app japones-geemu --region us-east-2` muestra `READY` cuando termina). Si la causa es el límite de almacenamiento de una rama, primero hay que borrar la rama o ampliar el plan; si se agotaron las BCU-horas, esperar al reinicio del ciclo (día 1 UTC) o ampliar el plan. La reanudación no es automática al recibir tráfico. El almacenamiento se sigue midiendo mientras el backend está pausado.
- El plan Basic no tiene sobreconsumo (overage) de backend: al superar las BCU-horas o el límite de una rama, el backend se pausa. Otros recursos conectados (por ejemplo Route 53, SMTP propio o registros de CloudWatch) pueden facturarse aparte.
- La app `japones-geemu` y su backend ya están creados en AWS; consumen cuota del plan Basic (BCU-horas y almacenamiento). Si se pausa el backend, no hay coste de backend mientras está pausado, pero el almacenamiento se sigue midiendo.

## Estructura del proyecto

```text
amplify.jsonc                 # app, deploy, backend.auth (JSON estricto, sin comentarios)
migrations/
  20261224000001_schema.sql   # tablas, índices, RLS, permisos y función record_attempt
  20261224000002_catalog.sql  # catálogo generado (kanji, vocabulario, enlaces, kana, etiquetas)
data/catalog/catalog.json     # catálogo que importa la app (generado)
data/catalog/metadata.json    # recuentos, fuentes, licencias y SHA de la migración
data/raw/                     # fuentes originales (ignorado por Git)
scripts/
  build-catalog.mjs           # genera catálogo + migración de forma determinista
  verify-catalog.mjs          # 5,883 comprobaciones del catálogo
  import-ffvi.mjs             # CLI de importación de etiquetas final-fantasy-vi
lib/                          # lógica pura y acceso a datos
  romaji.ts timer.ts fsrs.ts progress.ts game.ts study.ts catalog.ts types.ts
  api.ts backend.ts ffvi-import.ts format.ts speech.ts
components/                   # AuthProvider, AppNav, RequireAuth, tarjetas, UI
app/(main)/                   # Inicio, estudiar, resumen, progreso, kana, entrar, registro, recuperar, restablecer
app/jugar/page.tsx            # juego (sin cabecera ni navegación)
app/globals.css               # todo el estilo, sin animaciones
tests/                        # Vitest + PGlite + fixtures sintéticos
next.config.ts                # inlinea AMPLIFY_BACKEND_URL y AMPLIFY_BACKEND_PUBLISHABLE_KEY
```

Variables relevantes: `AMPLIFY_BACKEND_URL` y `AMPLIFY_BACKEND_PUBLISHABLE_KEY` las inyecta Amplify (`local run` o despliegue) y `next.config.ts` las expone al navegador; no son secretas. `GOOGLE_CLIENT_SECRET` solo existe como referencia en `amplify.jsonc` y su valor vive en `.secrets/client_secrets.env` (local) o como secreto `BACKEND` de cada entorno.

## Limitaciones conocidas

- **Pantallas y datos**: interfaz solo en español; no hay i18n, PWA ni modo sin conexión. La pronunciación usa la síntesis de voz del navegador (Web Speech API): puede no estar disponible o variar según navegador y voces instaladas; no hay archivos de audio propios.
- **Kana**: sin animación de trazos ni trazos de orden (fuera de alcance). El progreso de kana es independiente del progreso principal.
- **Catálogo**: 62 kanji no tienen ningún ejemplo compuesto disponible que cumpla los criterios y se muestran sin ejemplos (no se inventan). El nivel JLPT es orientativo y falta en 172 kanji; los significados en español de Kanji ES son generados por IA con revisión humana por muestreo y no constituyen un diccionario verificado; la licencia de `radicales.yaml` no consta en el archivo. La etiqueta `tourism` es editorial. No hay datos reales de Final Fantasy VI.
- **Solo kanji sueltos y compuestos**: las lecturas de vocabulario son las de la palabra; no se muestran acepciones por kanji dentro de la palabra ni audio grabado.
- **FSRS**: parámetros por defecto de `ts-fsrs` 6 sin fuzz, sin retención objetivo configurable por usuario, sin reprogramación manual. La programación se calcula en el navegador con `ts-fsrs` y se persiste mediante Data API; el servidor limita la actualización a una por elemento y sesión, pero no recalcula el intervalo (ver seguridad más abajo). Si necesitas una programación autoritativa en servidor o antipodificación de fraude, muévela a una función de confianza.
- **Seguridad**: las políticas RLS impiden leer o escribir datos de otros usuarios y el cliente nunca aporta `user_id`, pero un usuario autenticado puede, con llamadas directas a la Data API, escribir sus propias filas de `user_progress`/`game_sessions`/`review_logs` dentro de su cuenta (no hay endpoints de servidor propios que validen cada número). No hay panel de administración, eliminación de cuenta desde la UI, límites de tasa propios ni auditoría adicional a los registros de `review_logs`.
- **Correo**: la recuperación de contraseña depende del envío de correo de la autenticación gestionada. En local llega a Mailpit; en AWS debes comprobar la entrega en tu entorno (y configurar tu propio SMTP si lo necesitas). Con la configuración actual no se exige verificar el correo para registrarse; si activas `requireEmailVerification`, el flujo de registro muestra un aviso para revisar la bandeja.
- **Operación local**: requiere Docker/Finch y la primera descarga de imágenes pesa más de 1 GB; en Windows es necesario WSL para `aws amplifygen3 local run`. El despliegue en AWS está hecho en la app `japones-geemu` (`us-east-2`); Google OAuth aún no está configurado, así que sigue la lista de comprobación de Google cuando lo actives (registro, verificación de correo si aplica, Google, partida, resumen, progreso, aislamiento entre dos usuarios).
- **GitHub/AWS**: los despliegues automáticos, pausas y cuotas son comportamiento del servicio Amplify; revisa su documentación y precios vigentes antes de usar una cuenta real.
