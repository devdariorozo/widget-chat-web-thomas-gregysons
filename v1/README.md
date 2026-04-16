# widget-chat-web-thomas-greg-sons

**Autor:** Ramón Dario Rozo Torres  
**Última Modificación:** Ramón Dario Rozo Torres  
**Versión:** 1.0.0

## 📋 Descripción General

Widget de chat web integrable para Thomas Greg Sons, desarrollado como una solución escalable y modular que permite comunicación en tiempo real con los usuarios del sitio oficial. Sistema completo construido con arquitectura cliente-servidor que proporciona una experiencia de chat fluida y responsiva con integración de inteligencia artificial.

## 🏗️ Arquitectura del Sistema

```
┌─────────────────────┐    ┌──────────────────────┐    ┌──────────────────┐
│   Widget Frontend   │    │   API Backend        │    │   Base de        │
│   (JavaScript       │◄──►│   (Node.js +         │◄──►│   Datos          │
│    Vanilla)         │    │    Express)          │    │   (MySQL)        │
└─────────────────────┘    └──────────────────────┘    └──────────────────┘
                                        │
                                        ▼
                          ┌──────────────────────┐
                          │  Socket.IO          │
                          │  (Tiempo Real)      │
                          │  SoulChat (IA)      │
                          │  AWS S3 (Storage)   │
                          └──────────────────────┘
```

### Componentes Principales

- **Widget Frontend:** JavaScript embebible que se integra en cualquier página web
- **API Backend:** REST API con Node.js y Express para procesamiento de datos
- **Base de Datos:** MySQL con migraciones y sincronización de datos
- **WebSockets:** Socket.IO para comunicación en tiempo real
- **Almacenamiento:** AWS S3 para archivos y logs
- **Servicios Externos:** Integración con SoulChat para procesamiento de mensajes con IA
- **Schedulers:** Tareas programadas para mantenimiento automático (cierre de chats antiguos, subida de logs a S3)
- **Validadores:** Sistema completo de validación y sanitización con express-validator

## 🚀 Funcionalidades

### Funcionalidades Core

- **Chat en Tiempo Real:** Comunicación instantánea con múltiples usuarios mediante WebSockets
- **Gestión de Archivos:** Carga y descarga segura de documentos
- **Validación de Datos:** Sanitización y validación en todos los endpoints
- **Historial Completo:** Almacenamiento persistente de conversaciones
- **Integración IA:** Conexión con servicios SoulChat para respuestas inteligentes
- **Multiidioma:** Soporte para múltiples idiomas
- **Cierre Automático:** Gestión inteligente de chats antiguos e inactivos con múltiples mecanismos
- **Migración Automática:** Migración automática de chats y mensajes activos a históricos al cerrar
- **Pruebas de Carga:** Scripts de testing para validar rendimiento bajo alta concurrencia
- **Sincronización AWS:** Respaldo de logs en S3
- **Alertas de Inactividad:** Sistema progresivo de alertas por tiempo de inactividad
- **Garantía de Orden de Mensajes:** Sistema transaccional que garantiza orden correcto de mensajes iniciales (saludo + formulario) incluso bajo alta concurrencia
- **Gestión Avanzada de Conexiones:** Sistema de conexiones directas con semáforo, cola y reintentos automáticos con exponential backoff
- **Inserción Ordenada en Frontend:** Los mensajes se insertan automáticamente en orden correcto según su ID, incluso si llegan desordenados por Socket.IO

### Módulos del Sistema

- **Chat Widget:** Widget embebible responsivo
- **Mensajes:** Gestión de conversaciones con optimización de consultas
- **Archivos:** Carga y descarga de documentos
- **Logs:** Trazabilidad completa de operaciones con rotación diaria
- **Scheduler:** Mantenimiento automático del sistema
  - Cierre automático de chats antiguos (configurable por CRON)
  - Subida automática de logs a S3 (configurable por CRON)
- **WebSockets:** Comunicación bidireccional en tiempo real
- **Validadores:** Validación y sanitización exhaustiva de todos los datos de entrada

## 🔄 Mecanismos de Cierre de Chat

El sistema implementa múltiples mecanismos para cerrar chats, cada uno con su propio origen y descripción:

### 1. Cierre Manual por Usuario
- **Origen:** Usuario hace clic en el botón de cerrar (X)
- **Descripción:** "Se cierra el chat directamente por parte del usuario."
- **Comportamiento:** Crea mensaje de despedida y emite evento `chatClosed` por Socket.IO

### 2. Cierre desde Soul Chat (IA)
- **Origen:** El servicio de Soul Chat solicita el cierre del chat
- **Descripción:** "Se cierra el chat directamente por parte del servicio de soul chat."
- **Comportamiento:** Crea mensaje de despedida tipo "Fin Chat"
  
**Importante:** SoulChat puede cerrar por dos razones (y ambas quedan con la misma descripción estándar en el backend):

- La IA detecta que el usuario se despide y finaliza la interacción.
- Un agente trabajó con el usuario y finaliza la interacción.

La diferenciación entre estas dos razones se realiza **del lado de SoulChat** al momento del análisis.

### 3. Cierre Automático por Inactividad
- **Origen:** Sistema detecta 5 minutos de inactividad después de las alertas progresivas
- **Descripción:** "Chat cerrado por inactividad."
- **Comportamiento:** 
  - Emite alerta final de cierre por Socket.IO
  - Crea mensaje de cierre por inactividad
  - Notifica a Soul Chat con estado "CLOSE"
  - Sistema de reintentos automáticos (hasta 5 intentos) para notificar a Soul Chat

### 4. Cierre Programado (Scheduler)
- **Origen:** Tarea programada (CRON) que cierra chats antiguos automáticamente
- **Configuración:** `CRON_CERRAR_CHATS_ANTIGUOS` en `.env` (default: cada 30 minutos)
- **Criterio:** Chats abiertos por más de `TIEMPO_LIMITE_CHAT_ABIERTOS` horas (default: 24 horas)
- **Descripción:** Generada automáticamente desde los mensajes del chat (excluyendo formularios y HTML)

### Migración Automática de Datos

Al cerrar un chat, el sistema automáticamente:
- ✅ Migra el chat de `tbl_chat_activo` a `tbl_chat` (histórico)
- ✅ Migra todos los mensajes de `tbl_mensaje_activo` a `tbl_mensaje` (histórico)
- ✅ Genera descripción del chat basada en los mensajes (excluyendo formularios)
- ✅ Mantiene integridad referencial entre chats y mensajes

## ⏱️ Sistema de Alertas de Inactividad

### Comportamiento Esperado

El sistema implementa un mecanismo progresivo de alertas de inactividad que se activa cuando el usuario no responde después de que el bot envía un mensaje.

#### Ciclo de Inactividad Continua

El sistema cuenta el tiempo de inactividad desde el último mensaje válido del bot y muestra alertas progresivas:

```
Tiempo 0:00 → Bot envía mensaje válido (inicia contador)
Tiempo 2:00 → ⚠️ Alerta de 2 minutos de inactividad
Tiempo 3:00 → ⚠️ Alerta de 3 minutos de inactividad (1 minuto después)
Tiempo 4:00 → ⚠️ Alerta de 4 minutos de inactividad (1 minuto después)
Tiempo 5:00 → ⚠️ Alerta de 5 minutos + Cierre automático del chat
```

**Características importantes:**

- ✅ **Secuencial:** Las alertas se muestran en orden (2 → 3 → 4 → 5 minutos)
- ✅ **Acumulativo:** El tiempo se cuenta desde el inicio de la inactividad, no desde la última alerta
- ✅ **No resetea:** Los mensajes de alerta de inactividad NO resetean el contador
- ✅ **Progresivo:** Cada alerta aparece exactamente 1 minuto después de la anterior

#### Reinicio del Contador

El contador de inactividad se reinicia completamente a cero cuando:

1. **Usuario envía un mensaje:** Cualquier actividad del usuario resetea el contador
2. **Bot envía mensaje válido:** Mensajes del bot que NO sean de tipo excluido reinician el contador
3. **Antes de 2 minutos:** Si hay actividad antes de los 2 minutos, el ciclo vuelve a empezar

**Tipos de mensajes que NO resetean el contador:**

- Mensajes de tipo `'Inactividad'` (las propias alertas)
- Mensajes de tipo `'Fin Chat'`
- Mensajes de tipo `'Error API'`
- Mensajes de tipo `'Formulario'`

#### Ejemplo de Flujo

```
[00:00] Bot: "Hola, ¿en qué puedo ayudarte?"
         → Contador inicia en 0

[02:00] Sistema: "⚠️ Llevas 2 minutos sin responder"
         → Contador: 2 minutos (alerta mostrada, NO resetea)

[03:00] Sistema: "⚠️ Llevas 3 minutos sin responder"
         → Contador: 3 minutos (1 minuto después de la alerta anterior)

[03:30] Usuario: "Disculpa, estaba ocupado"
         → Contador se reinicia a 0 (actividad del usuario)

[05:30] Bot: "No te preocupes, ¿cómo puedo ayudarte?"
         → Contador inicia nuevamente en 0

[07:30] Sistema: "⚠️ Llevas 2 minutos sin responder"
         → Nuevo ciclo iniciado desde el último mensaje del bot
```

### Configuración Técnica

El sistema utiliza:

- **Intervalo de verificación:** Cada 10 segundos
- **Umbrales configurados:** 2, 3, 4 y 5 minutos (120, 180, 240, 300 segundos)
- **Tracking:** Variable `ultimoUmbralAlcanzado` para rastrear el progreso
- **Exclusión:** Tipos de mensaje excluidos no resetean el contador

## 📦 Stack Tecnológico

### Frontend

| Tecnología          | Versión | Descripción              |
| ------------------- | ------- | ------------------------ |
| **JavaScript**      | ES6+    | Lenguaje de programación |
| **Materialize CSS** | (CDN)   | Framework CSS responsivo |
| **Socket.IO Client** | ^4.8.3 | Cliente WebSocket        |

### Backend

| Tecnología       | Versión | Descripción           |
| ---------------- | ------- | --------------------- |
| **Node.js**      | 22.3.0  | Entorno de ejecución  |
| **Express.js**   | ^4.19.2 | Framework web         |
| **MySQL**        | 8.0+    | Base de datos        |
| **Socket.IO**    | ^4.8.3  | WebSockets servidor   |
| **mysql2**       | ^3.11.0 | Cliente MySQL         |
| **Morgan**       | ^1.10.0 | Logging HTTP          |
| **Pino**         | ^10.1.0 | Logging de aplicación |
| **Rate Limiter** | Custom  | Control de tráfico    |
| **AWS SDK**      | ^3.922.0| Almacenamiento S3     |
| **Handlebars**   | ^8.0.1  | Motor de plantillas   |
| **Axios**        | ^1.7.9  | Cliente HTTP          |

### Base de Datos

| Tecnología      | Versión | Descripción                         |
| --------------- | ------- | ----------------------------------- |
| **MySQL**       | 8.0+    | Sistema de gestión de base de datos |
| **Migraciones** | SQL     | Scripts de estructura y esquema     |
| **Seeds**       | SQL     | Datos iniciales y de prueba         |

### DevOps

| Tecnología         | Versión | Descripción        |
| ------------------ | ------- | ------------------ |
| **Docker**         | 24+     | Contenedorización  |
| **Docker Compose** | 1.29+   | Orquestación local |
| **Nginx**          | Latest  | Reverse proxy      |

## 🛠️ Instalación y Configuración

### Requisitos Previos

- **Node.js** 22.3.0 o superior
- **npm** 6.0 o superior
- **MySQL** 8.0 o superior
- **Git** - Sistema de control de versiones
- **Docker** y **Docker Compose** (opcional, para instalación con Docker)
- Credenciales válidas para AWS S3
- Token/API key de SoulChat

### 🔧 Instalación Tradicional

#### Pasos

1. **Clonar el repositorio:**

   ```bash
   git clone https://dev.azure.com/MontecheloPipelines/ThomasGreg/_git/Widget_WEB_%20ThomasGreg_Sons.git
   cd Widget_WEB_%20ThomasGreg_Sons/v1
   ```

2. **Instalar dependencias:**

   ```bash
   # Dentro de la carpeta v1 ejecutar el comando:
   npm install
   ```

3. **Configurar variables de entorno:**

   ```bash
   cp .env.example .env
   # Editar .env con las configuraciones específicas:
   # - Parametros configuracion del proyecto y ambiente
   # - Parametros configuracion del servidor
   # - Parametros configuracion de la session
   # - Parametros configuracion de la base de datos
   # - Parametros configuracion alta carga
   # - Parametros configuracion de socket.io
   # - Parametros configuracion de seguridad - CORS
   # - Parametros configuracion de rate limiting
   # - Parametros configuracion tiempo duracion chats abiertos
   # - Parametros configuracion de scheduler cerrar chats antiguos
   # - Parametros configuracion de aws s3 para logs
   # - Parametros configuracion de scheduler subida logs a S3
   # - Parametros configuracion de soul chat
   # - Parametros configuracion de tiempo espera notificacion soul chat
   ```

4. **Ejecutar migraciones de base de datos:**

   ```bash
   # Ubicarse en la carpeta migrations
   cd migrations
   # Ejecutar en orden:
   # 1. Crear base de datos
   # 2. Crear tabla tbl_chat
   # 3. Crear tabla tbl_historico_chat
   # 4. Crear triggers
   # 5. Crear indices
   # 5. Crear tablas de mensajes (mismo orden)
   ```

5. **Cargar datos iniciales (opcional):**

   ```bash
   cd ../seeds
   # Ejecutar scripts de seeds si existen
   ```

6. **Configurar permisos:**

   ```bash
   # La carpeta uploads debe tener permisos totales
   chmod -R 777 uploads/
   ```

7. **Iniciar el servidor:**

   ```bash
   # Dentro de la carpeta v1 ejecutar el comando:
   npm run dev    # Desarrollo
   npm run qa     # QA
   npm run pro    # Producción
   ```

### 🐳 Instalación con Docker

#### Modo Docker (App + MySQL Local)

Permite ejecutar la aplicación en un contenedor Docker, conectándose a tu base de datos MySQL local. Ideal para desarrollo y pruebas sin duplicar servidores de base de datos.

**Requisitos:**
- Docker Desktop instalado
- Docker Compose (incluido en Docker Desktop)
- MySQL local corriendo en tu máquina (fuera de Docker)

**Configuración:**
1. **Variables de entorno**: El archivo `.env` contiene toda la configuración necesaria para la app y la conexión a tu MySQL local.
2. **Asegúrate de que tu MySQL local esté corriendo y accesible.**

**Comandos principales:**

```bash
# Crear imagen de Docker
docker compose build --no-cache

# Levantar la app en Docker
docker compose up

# Realizar testing al widget
docker compose up widget_chat_web_thomas_gregysons_testwidget

# Detener la app en Docker
docker compose down

# Ver contenedores
docker compose ps -a

# Ver imagenes
docker images -a

# Eliminar contenedores
docker rm id_contenedor

# Eliminar imagenes
docker rmi nombre_imagen

```

## 📁 Estructura del Proyecto

```
Widget_WEB_%20ThomasGreg_Sons/
├── v1/                       # Versión actual de la API
│   ├── assets/               # Archivos estáticos (CSS, JS, imágenes, fuentes)
│   ├── config/               # Configuración de base de datos
│   ├── controllers/          # Lógica de negocio (chat, mensajes)
│   ├── helpers/              # Funciones auxiliares
│   ├── logger/               # Sistema de logging con rotación diaria
│   ├── middlewares/          # Middlewares Express (rate limiting, validación)
│   ├── migrations/           # Scripts de migración SQL
│   ├── models/               # Modelos de datos (chat, mensaje, arbolChatBot)
│   ├── routes/              # Rutas de la API
│   ├── schedulers/           # Tareas programadas (cierre de chats, subida a S3)
│   ├── seeds/                # Datos iniciales
│   ├── services/             # Servicios de negocio (AWS S3, SoulChat)
│   ├── sockets/              # Manejo de WebSockets (Socket.IO)
│   ├── testing/             # Tests y pruebas de carga
│   ├── uploads/             # Archivos cargados por usuarios
│   ├── utils/               # Utilidades y helpers (socketEmitter)
│   ├── validators/          # Validadores de datos
│   ├── views/               # Vistas Handlebars
│   ├── widget/              # Widget embebible (JavaScript y CSS)
│   ├── app.js               # Punto de entrada principal
│   ├── package.json         # Dependencias del proyecto
│   ├── Dockerfile           # Configuración Docker
│   └── docker-compose.yml   # Orquestación Docker
├── 🚀 deploys/
│   └── Contiene las solicitudes y documentación de despliegues para el sistema.
├── 📋 material-apoyo/
│   └── Contiene plantillas y archivos de soporte para usuarios que facilitan el levantamiento de la aplicación.
├── 🔐 accesos/
│   └── Contiene información de conexión y configuración de servicios externos (SoulChat).
└── actas/
    └── Documentación de reuniones y decisiones técnicas.
```

## 🚀 WebSockets en Tiempo Real

El sistema utiliza **Socket.IO** para comunicación en tiempo real, eliminando el polling HTTP y mejorando significativamente el rendimiento:

- ✅ **Mensajes instantáneos** (< 10ms de latencia)
- ✅ **Sin polling** (0 consultas/segundo vs 400 antes)
- ✅ **Reconexión automática** si se pierde la conexión
- ✅ **Sincronización automática** al conectar/reconectar
- ✅ **Sin dependencias externas de cache** - El sistema funciona directamente con MySQL
- ✅ **Optimización con tabla temporal MySQL** - Ver `ANALISIS_OPTIMIZACION_BD.md` para optimización de consultas

**📚 Documentación completa:** Ver `DOCUMENTACION_WEBSOCKETS.md`  
**🔧 Guía rápida:** Ver `GUIA_REFERENCIA_RAPIDA_WEBSOCKETS.md`  
**🐛 Troubleshooting:** Ver `TROUBLESHOOTING_WEBSOCKETS.md`

## 🔒 Seguridad

### Medidas Implementadas

- **CORS:** Configuración restrictiva y específica de orígenes
- **Rate Limiting:** Control de tráfico en endpoints críticos (configurable por IP)
- **Validación:** Sanitización de entrada en todos los endpoints con express-validator
- **Encriptación:** Datos sensibles encriptados en base de datos
- **HTTPS:** Comunicación segura en producción
- **Variables de Entorno:** Credenciales nunca en el código
- **Gestión de Conexiones:** Sistema de conexiones directas con semáforo, cola y reintentos automáticos

### Sistema de Validación

El sistema implementa validación exhaustiva en todos los endpoints usando `express-validator`:

#### Validaciones Implementadas

- **Chat:**
  - Creación de chat (idChatWeb requerido)
  - Formulario inicial (todos los campos del formulario validados)
  - Monitor (fechas, formato, rangos)
  - Cierre de chat

- **Mensajes:**
  - Creación de mensajes (contenido, tipo, estado)
  - Mensajes desde Soul Chat (validación completa de estructura)
  - Listado de no leídos
  - Lectura de mensajes
  - Adjuntar archivos (validación de tipos y tamaños)
  - Vigilancia de inactividad (tiempo, flags booleanos)

- **Archivos:**
  - Validación de tipos permitidos (pdf, xls, xlsx, jpg, png, doc, docx)
  - Validación de tamaño máximo (5 MB)
  - Validación de cantidad máxima (5 archivos por mensaje)

#### Sanitización

- **Trim automático:** Todos los campos de texto se sanitizan con `.trim()`
- **Validación de tipos:** Números, fechas, emails, URLs
- **Validación de longitud:** Límites de caracteres según campo
- **Validación de formato:** Fechas, emails, números de teléfono

### Buenas Prácticas

- Logs de auditoría para todas las operaciones críticas
- Validación de archivos antes del procesamiento
- Timeouts configurados en peticiones HTTP (SoulChat: 15s)
- Protección contra inyección SQL mediante parámetros preparados
- Headers de seguridad configurados
- Validación exhaustiva con express-validator en todos los endpoints
- Sanitización automática de entrada (trim, escape)

## 🔄 Sistema de Gestión de Conexiones a Base de Datos

### Estrategia de Conexiones Directas

El sistema utiliza una estrategia innovadora de **conexiones directas** en lugar de un pool tradicional de conexiones:

#### Características Principales

- **Sin Conexiones Sleep:** Cada conexión se crea, usa y cierra completamente, evitando conexiones inactivas
- **Semáforo de Concurrencia:** Controla el número máximo de conexiones simultáneas (configurable: `MAX_CONCURRENT_CONNECTIONS`)
- **Cola de Conexiones:** Sistema de cola FIFO para manejar picos de carga (hasta 2000 conexiones en espera)
- **Timeout Configurable:** Timeout de cola configurable desde `.env` (`DB_CONNECTION_QUEUE_TIMEOUT`, default: 30 segundos)
- **Reintentos Automáticos:** Sistema de reintentos con exponential backoff para errores recuperables (hasta 2 reintentos)

#### Errores Recuperables con Reintentos

El sistema reintenta automáticamente operaciones que fallan por:
- `PROTOCOL_CONNECTION_LOST`: Conexión perdida
- `ECONNRESET`: Conexión reseteada
- `ETIMEDOUT`: Timeout de conexión
- `ER_LOCK_WAIT_TIMEOUT`: Timeout de bloqueo en MySQL
- Timeouts de cola de conexiones

#### Configuración Recomendada

```env
# Para 400-600 usuarios simultáneos con 100% de éxito
MAX_CONCURRENT_CONNECTIONS=500
DB_CONNECTION_QUEUE_TIMEOUT=30000  # 30 segundos
```

### Ventajas sobre Pool Tradicional

- ✅ **Mejor control de recursos:** No mantiene conexiones inactivas
- ✅ **Mayor escalabilidad:** Maneja picos de carga con cola
- ✅ **Recuperación automática:** Reintentos para errores transitorios
- ✅ **Configuración flexible:** Ajustable según carga esperada

## 📊 Rendimiento

### Optimizaciones Implementadas

- **Caché:** Caché de respuestas frecuentes
- **Índices:** Índices de base de datos optimizados para consultas frecuentes
- **Gestión de Conexiones Directas:** Sistema de conexiones directas con semáforo y cola (no pool tradicional)
  - **Semáforo de Concurrencia:** Limita conexiones simultáneas (configurable: MAX_CONCURRENT_CONNECTIONS)
  - **Cola de Conexiones:** Sistema de cola con timeout configurable (DB_CONNECTION_QUEUE_TIMEOUT)
  - **Sin Conexiones Sleep:** Cada conexión se cierra inmediatamente después de usarse
  - **Reintentos Automáticos:** Sistema de reintentos con exponential backoff para errores recuperables
- **Transacciones Atómicas:** Mensajes iniciales creados en transacciones para garantizar orden 100%
- **Queries Optimizadas:** Eliminación de consultas redundantes y ALTER TABLE innecesarios
- **Procesamiento Asíncrono:** arbolChatBot procesado de forma asíncrona para no bloquear respuestas HTTP
- **Compresión:** Gzip habilitado en respuestas HTTP
- **Rate Limiting:** Configurable para pruebas de carga (DISABLE_RATE_LIMIT)
- **Ordenamiento Inteligente:** Frontend inserta mensajes en orden correcto por ID automáticamente

### Garantía de Orden de Mensajes Iniciales

El sistema garantiza que los mensajes iniciales (saludo + formulario) siempre se muestren en el orden correcto, incluso bajo alta concurrencia:

#### Implementación Multi-Capa

1. **Base de Datos (Transacción Atómica):**
   - Ambos mensajes se crean en una sola transacción
   - Delay explícito de 500ms dentro de la transacción entre saludo y formulario
   - Verificación explícita del orden (saludo ID < formulario ID)
   - Si el orden es incorrecto, se hace rollback automático

2. **Socket.IO (Emisión Ordenada):**
   - Saludo se emite primero
   - Delay de 500ms antes de emitir formulario
   - Garantiza orden en la transmisión

3. **Frontend (Inserción Ordenada):**
   - Los mensajes se insertan automáticamente en orden correcto según su ID
   - Si llegan desordenados por Socket.IO, se reordenan antes de mostrar
   - Garantiza orden en la visualización

#### Resultado

✅ **100% de garantía** de orden correcto incluso con 400+ usuarios simultáneos

### Límites del Sistema

- **Archivo Máximo:** 5 MB por archivo
- **Conexiones Concurrentes:** 
  - **Máximo configurable:** 500 conexiones simultáneas (MAX_CONCURRENT_CONNECTIONS)
  - **Cola de conexiones:** Hasta 2000 conexiones en espera
  - **Timeout de cola:** 30 segundos configurable (DB_CONNECTION_QUEUE_TIMEOUT)
  - **Usuarios simultáneos:** 400-600 usuarios con 100% de éxito (objetivo validado)
- **Rate Limiting:** Configurable desde .env (default: 100000 peticiones por minuto)
- **Timeout Backend:** 30 segundos por petición
- **Timeout Widget:** 30 segundos por petición
- **Timeout SoulChat:** 15 segundos (configurable via SOUL_CHAT_TIMEOUT)
- **Almacenamiento:** Límite configurable en AWS S3
- **MySQL max_connections:** Recomendado 630 (aplicación usa 500, deja 130 libres)
- **Reintentos Automáticos:** Hasta 2 reintentos con exponential backoff para errores recuperables

### Adjuntos Permitidos

- **Archivos:** pdf, xls, xlsx, jpg, png, doc, docx
- **Tamaño Máximo:** 5 MB por archivo
- **Máximo de Archivos:** 5 archivos por mensaje

### Monitoreo

- Logs detallados de rendimiento y errores con rotación diaria
- Alertas automáticas para errores críticos
- Métricas de uso disponibles en dashboard
- Sistema de logging con Pino y rotación automática a S3

## 🏃‍♂️ Uso del Sistema

### Iniciar Servicios

```bash
# Desarrollo
npm run dev

# QA
npm run qa

# Producción
npm run pro
```

### Con Docker

```bash
# Iniciar
docker-compose up -d

# Ver logs
docker-compose logs -f app

# Detener
docker-compose down
```

### Scripts Disponibles

```bash
npm run dev              # Desarrollo con nodemon
npm run qa              # QA
npm run pro             # Producción
npm run testwidget      # Ejecutar pruebas de carga del widget (400 usuarios simultáneos, 20 turnos cada uno)
npm run testsoulchat    # Ejecutar pruebas de SoulChat
npm run docker:view     # Ver contenedores Docker
npm run docker:up       # Levantar app en Docker
npm run docker:logs     # Ver logs Docker
npm run docker:down     # Detener app Docker
```

## 🔑 Acceso a la Aplicación

### URLs de Acceso (Según Ambiente)

**Desarrollo:**

- Widget: http://localhost:5005/widget/chatWeb.js
- API: http://localhost:5005
- Monitor: http://localhost:5005/widget/chat/monitor

**QA:**

- Widget: https://demothomasgregysons.rpagroupcos.com/widget/chatWeb.js
- API: https://demothomasgregysons.rpagroupcos.com
- Monitor: https://demothomasgregysons.rpagroupcos.com/widget/chat/monitor

**Producción:**

- Widget: https://idcexteriorchatbot.mysoul.software/widget/chatWeb.js
- API: https://idcexteriorchatbot.mysoul.software
- Monitor: https://idcexteriorchatbot.mysoul.software/widget/chat/monitor

## ⏰ Tareas Programadas (Schedulers)

El sistema incluye dos schedulers automáticos que se ejecutan según configuración CRON:

### 1. Cierre Automático de Chats Antiguos

**Archivo:** `schedulers/cerrarChatsAntiguos.scheduler.js`

- **Propósito:** Cierra automáticamente chats que han estado abiertos por más tiempo del configurado
- **Configuración:** 
  - `CRON_CERRAR_CHATS_ANTIGUOS`: Horario de ejecución (default: `'0 * * * *'` - cada hora)
  - `TIEMPO_LIMITE_CHAT_ABIERTOS`: Horas límite antes de cerrar (default: `24` horas)
- **Comportamiento:**
  - Busca chats abiertos (`estado_gestion = 'Abierto'`) por más de X horas
  - Genera descripción automática desde los mensajes del chat
  - Cierra el chat y migra a histórico
  - Notifica a Soul Chat del cierre

### 2. Subida Automática de Logs a S3

**Archivo:** `schedulers/subidaLogsS3.scheduler.js`

- **Propósito:** Sube automáticamente los logs del sistema a AWS S3 para respaldo
- **Configuración:**
  - `S3_UPLOAD_CRON_SCHEDULE`: Horario de ejecución (default: `'0 * * * *'` - cada hora)
  - `S3_DELETE_AFTER_UPLOAD`: Eliminar logs locales después de subir (default: `false`)
- **Comportamiento:**
  - Solo se ejecuta en ambiente de producción (`PROJECT_ENV === 'PRO'`)
  - Busca archivos de log en la carpeta `logger/logs/`
  - Sube a S3 manteniendo estructura de carpetas
  - Opcionalmente elimina logs locales después de subir exitosamente

### Configuración de Schedulers

Los schedulers se inician automáticamente al iniciar la aplicación (`app.js`). Para deshabilitarlos temporalmente, comentar las líneas correspondientes en `app.js`.

## 📝 Control de Logs

### Sistema de Logging con Rotación Diaria Automática

El sistema implementa un logger con rotación automática diaria que crea un archivo nuevo cada día sin necesidad de reiniciar la aplicación.

**Ejemplo práctico:**

```
Día 1 (03 de noviembre):
Crea: widget-idc-exterior-chat-bot-PRO-2025-11-03.log
Todos los logs del día 03 se escriben ahí

Pasa medianoche (04 de noviembre a las 00:00):
Detecta el cambio de día automáticamente
Cierra el archivo del 03
Crea: widget-idc-exterior-chat-bot-PRO-2025-11-04.log
Todos los logs del día 04 se escriben ahí

Día 5 (05 de noviembre):
Detecta el cambio de día
Cierra el archivo del 04
Crea: widget-idc-exterior-chat-bot-PRO-2025-11-05.log
Y así sucesivamente...
```

**Características:**

- ✅ Rotación automática cada día sin reiniciar
- ✅ Cada día tiene su propio archivo
- ✅ Funciona con aplicaciones que corren 24/7
- ✅ Cierra correctamente el archivo anterior antes de crear el nuevo
- ✅ Mantiene permisos correctos en cada nuevo archivo
- ✅ Subida automática a S3 cada hora (configurable)

## 🧪 Sistema de Pruebas y Testing

### Pruebas de Carga del Widget (`testWidget.js`)

El sistema incluye un script completo de pruebas de carga que simula usuarios simultáneos:

#### Características

- **Simulación Realista:** Simula usuarios completos con múltiples turnos de conversación
- **Socket.IO Opcional:** Puede usar WebSockets o HTTP tradicional
- **Configuración Flexible:** 
  - Número de usuarios simultáneos (default: 400)
  - Turnos por usuario (default: 20)
  - Delay entre mensajes configurable
- **Métricas Detalladas:**
  - Tasa de éxito de creación de chats
  - Tasa de éxito de envío de mensajes
  - Tasa de éxito global (todas las operaciones)
  - Percentiles de latencia (p50/p95/p99)
  - Snapshot de entorno del runner (Node/CPU/RAM, límites cgroup, ulimits)
  - Tiempo total de ejecución
  - Estadísticas por usuario

#### Uso

```bash
# Ejecutar prueba con configuración por defecto (según script)
npm run testwidget

# Ejecutar con URL personalizada
node testing/testWidget.js http://localhost:5005

# Modo silencioso (reduce logging)
MODO_SILENCIOSO=true npm run testwidget
```

#### Configuración en el Script

```javascript
const USUARIOS_SIMULTANEOS = 400;      // Usuarios a simular
const NUMERO_TURNOS = 20;              // Turnos por usuario
const DELAY_ENTRE_MENSAJES = 1000;     // ms entre mensajes
const ESPERA_RESPUESTA = 2000;         // ms esperando respuesta
const USAR_SOCKET_IO = true;           // Usar Socket.IO o HTTP
```

#### Resultados Esperados

Para 400 usuarios simultáneos:
- ✅ **Tasa de éxito chats:** 100%
- ✅ **Tasa de éxito mensajes:** > 90% (objetivo: 100%)
- ⏱️ **Tiempo total:** ~60-70 segundos

### Pruebas de Soul Chat (`testSoulChat.js`)

Script para probar la integración con Soul Chat de forma independiente:

```bash
npm run testsoulchat
```

## 📚 Documentación Adicional

### **Optimización:**
- `backlog.md` - Notas de desarrollo y decisiones técnicas

## 📞 Soporte

### Contacto

- **Desarrollador:** Ramón Dario Rozo Torres
- **Empresa:** MONTECHELO S.A.S

## 🤝 Contribución

- **Repositorio**: https://dev.azure.com/MontecheloPipelines/ThomasGreg/_git/Widget_WEB_%20ThomasGreg_Sons

### Flujo de Trabajo

1. **Crear una rama desde master:**

   ```bash
   git checkout -b nombre_tu_rama
   ```

2. **Realizar cambios y commits descriptivos:**

   ```bash
   git commit -m "Descripción clara del cambio"
   ```

3. **Hacer push a tu rama:**

   ```bash
   git push origin nombre_tu_rama
   ```

4. **Crear Pull Request a la rama quality**

5. **Si es aprobado, merge a master**

6. **Solicitar deploy**

### Estándares de Código

- Usar nomenclatura clara y consistente
- Incluir comentarios en código complejo
- Seguir la estructura de carpetas existente
- Validar cambios localmente antes de push
- Escribir commits descriptivos
- Ejecutar pruebas de carga antes de merge a master

## 📄 Licencia

**© 2025 MONTECHELO S.A.S - Todos los derechos reservados**
