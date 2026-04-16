-- ! ================================================================================================================================================
-- !                                              ÍNDICES PARA TBL_MENSAJE
-- ! ================================================================================================================================================
-- @author Asistente AI (9 de Enero de 2026)
-- @lastModified Asistente AI (9 de Enero de 2026)
-- @version 1.0.0
-- v1/migrations/widget/mensaje/2025_01_24_add_indexes_tbl_mensaje.sql

-- Índice compuesto para listar conversaciones (msg_fk_id_chat) y ordenar por fecha descendente
CREATE INDEX idx_mensaje_chat_fecha ON tbl_mensaje (msg_fk_id_chat, msg_fecha DESC);

-- Índice para búsquedas por remitente (filtrarUltimoMensaje)
CREATE INDEX idx_mensaje_remitente ON tbl_mensaje (msg_remitente);

-- Índice compuesto para verificar mensajes recientes (existeMensajeReciente)
CREATE INDEX idx_mensaje_chat_remitente_tipo_fecha ON tbl_mensaje (msg_fk_id_chat, msg_remitente, msg_tipo, msg_fecha);

-- Índice para lecturas no leídas (si se filtra por msg_lectura)
CREATE INDEX idx_mensaje_lectura ON tbl_mensaje (msg_lectura);

-- Índice para estado y tipo (optimización adicional para filtros comunes)
CREATE INDEX idx_mensaje_estado_tipo ON tbl_mensaje (msg_estado, msg_tipo);