-- ! ================================================================================================================================================
-- !                                           SQL PARA CREAR TABLA MENSAJE ACTIVO (OPTIMIZACIÓN)
-- ! ================================================================================================================================================
-- @author Asistente AI (25 de Enero de 2025)
-- @lastModified Asistente AI (25 de Enero de 2025)
-- @version 1.0.0
-- v1/migrations/widget/mensaje/2025_01_25_create_tbl_mensaje_activo.sql
-- 
-- Descripción: Tabla temporal para mensajes de chats activos.
--              Esta tabla optimiza las consultas de mensajes no leídos al reducir
--              significativamente el número de registros consultados.
--              Los mensajes se migran a tbl_mensaje cuando el chat se cierra.

-- ! ELIMINAR TABLA SI EXISTE
DROP TABLE IF EXISTS `tbl_mensaje_activo`;

-- ! CREAR TABLA BAJO LAS SIGUIENTES ESPECIFICACIONES
CREATE TABLE `tbl_mensaje_activo` (
  `msg_id` int NOT NULL AUTO_INCREMENT,
  `msg_fecha` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `msg_fk_id_chat` int NOT NULL,
  `msg_remitente` varchar(255) NOT NULL DEFAULT '-',
  `msg_estado` varchar(45) NOT NULL DEFAULT '-',
  `msg_tipo` varchar(45) NOT NULL DEFAULT '-',
  `msg_contenido` longtext NOT NULL,
  `msg_enlaces` varchar(1000) NOT NULL DEFAULT '-',
  `msg_lectura` varchar(45) NOT NULL DEFAULT '-',
  `msg_descripcion` varchar(255) NOT NULL DEFAULT '-',
  `msg_registro` varchar(45) NOT NULL DEFAULT '-',
  `msg_actualizacion` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `msg_responsable` varchar(45) NOT NULL DEFAULT '-',
  PRIMARY KEY (`msg_id`),
  
  -- Índices optimizados para consultas frecuentes
  -- Índice compuesto para listarNoLeido (msg_remitente, msg_lectura, msg_fecha)
  INDEX `idx_remitente_lectura_fecha` (`msg_remitente`, `msg_lectura`, `msg_fecha` DESC),
  
  -- Índice para listar conversación por chat (msg_fk_id_chat, msg_fecha)
  INDEX `idx_chat_fecha` (`msg_fk_id_chat`, `msg_fecha` DESC),
  
  -- Índice para búsquedas por remitente (filtrarUltimoMensaje)
  INDEX `idx_remitente` (`msg_remitente`),
  
  -- Índice compuesto para verificar mensajes recientes (existeMensajeReciente)
  INDEX `idx_chat_remitente_tipo_fecha` (`msg_fk_id_chat`, `msg_remitente`, `msg_tipo`, `msg_fecha`),
  
  -- Índice para lecturas (msg_lectura)
  INDEX `idx_lectura` (`msg_lectura`),
  
  -- Índice para estado y tipo
  INDEX `idx_estado_tipo` (`msg_estado`, `msg_tipo`)
) ENGINE=InnoDB 
  DEFAULT CHARSET=utf8mb4 
  COLLATE=utf8mb4_0900_ai_ci
  COMMENT='Mensajes de chats activos - Se migran a tbl_mensaje al cerrar el chat';

