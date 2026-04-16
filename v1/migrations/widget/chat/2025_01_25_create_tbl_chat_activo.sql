-- ! ================================================================================================================================================
-- !                                           SQL PARA CREAR TABLA CHAT ACTIVO (OPTIMIZACIÓN)
-- ! ================================================================================================================================================
-- @author Asistente AI (25 de Enero de 2025)
-- @lastModified Asistente AI (25 de Enero de 2025)
-- @version 1.0.0
-- v1/migrations/widget/chat/2025_01_25_create_tbl_chat_activo.sql
-- 
-- Descripción: Tabla temporal para chats activos.
--              Esta tabla optimiza las consultas de chats al reducir
--              significativamente el número de registros consultados.
--              Los chats se migran a tbl_chat cuando se cierran.

-- ! ELIMINAR TABLA SI EXISTE
DROP TABLE IF EXISTS `tbl_chat_activo`;

-- ! CREAR TABLA BAJO LAS SIGUIENTES ESPECIFICACIONES
CREATE TABLE `tbl_chat_activo` (
  `cht_id` int NOT NULL AUTO_INCREMENT,
  `cht_fecha` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `cht_tipo` varchar(45) NOT NULL DEFAULT '-',
  `cht_remitente` varchar(255) NOT NULL DEFAULT '-',
  `cht_estado` varchar(45) NOT NULL DEFAULT '-',
  `cht_gestion` varchar(45) NOT NULL DEFAULT '-',
  `cht_arbol` varchar(45) NOT NULL DEFAULT '-',
  `cht_control_api` LONGTEXT,
  `cht_control_peticiones` varchar(45) NOT NULL DEFAULT 0,
  `cht_resultado_api` LONGTEXT,
  `cht_nombres` varchar(45) NOT NULL DEFAULT '-',
  `cht_apellidos` varchar(45) NOT NULL DEFAULT '-',
  `cht_numero_cedula` varchar(45) NOT NULL DEFAULT '-',
  `cht_pais_residencia` varchar(250) NOT NULL DEFAULT '-',
  `cht_ciudad_residencia` varchar(250) NOT NULL DEFAULT '-',
  `cht_indicativo_pais` varchar(45) NOT NULL DEFAULT '-',
  `cht_numero_celular` varchar(45) NOT NULL DEFAULT '-',
  `cht_correo_electronico` varchar(45) NOT NULL DEFAULT '-',
  `cht_autorizacion_datos_personales` varchar(45) NOT NULL DEFAULT 'No',
  `cht_adjuntos` varchar(45) NOT NULL DEFAULT 'No',
  `cht_ruta_adjuntos` varchar(1000) NOT NULL DEFAULT '-',
  `cht_descripcion` varchar(255) NOT NULL DEFAULT '-',
  `cht_registro` varchar(45) NOT NULL DEFAULT 'Activo',
  `cht_actualizacion` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `cht_responsable` varchar(45) NOT NULL DEFAULT 'Chat Web Thomas Greg y Sons',
  PRIMARY KEY (`cht_id`),
  
  -- Índices optimizados para consultas frecuentes
  -- Índice para búsquedas por remitente (filtrar) - MÁS FRECUENTE
  INDEX `idx_remitente` (`cht_remitente`),
  
  -- Índice compuesto para verificar duplicados (verificarDuplicado)
  INDEX `idx_remitente_gestion_registro` (`cht_remitente`, `cht_gestion`, `cht_registro`),
  
  -- Índice para fecha de creación (listarChatsAbiertosAntiguos)
  INDEX `idx_fecha_creacion` (`cht_fecha` DESC),
  
  -- Índice para estado (optimización para filtros por estado)
  INDEX `idx_estado` (`cht_estado`),
  
  -- Índice para gestión (optimización para filtros por gestión Abierto/Cerrado)
  INDEX `idx_gestion` (`cht_gestion`),
  
  -- Índice compuesto para gestión y registro (listarChatsAbiertosAntiguos)
  INDEX `idx_gestion_registro_fecha` (`cht_gestion`, `cht_registro`, `cht_fecha`)
) ENGINE=InnoDB 
  DEFAULT CHARSET=utf8mb4 
  COLLATE=utf8mb4_0900_ai_ci
  COMMENT='Chats activos - Se migran a tbl_chat al cerrar el chat';

