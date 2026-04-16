-- ! ================================================================================================================================================
-- !                                              ÍNDICES PARA TBL_CHAT
-- ! ================================================================================================================================================
-- @author Asistente AI (9 de Enero de 2026)
-- @lastModified Asistente AI (9 de Enero de 2026)
-- @version 1.0.0
-- v1/migrations/widget/chat/2025_01_24_add_indexes_tbl_chat.sql

-- Índice para búsquedas por remitente (filtrar)
CREATE INDEX idx_chat_remitente ON tbl_chat (cht_remitente);

-- Índice compuesto para verificar duplicados (verificarDuplicado)
CREATE INDEX idx_chat_remitente_gestion_registro ON tbl_chat (cht_remitente, cht_gestion, cht_registro);

-- Índice para fecha de creación (si se ordena por chats recientes)
CREATE INDEX idx_chat_fecha_creacion ON tbl_chat (cht_fecha DESC);

-- Índice para estado (optimización para filtros por estado)
CREATE INDEX idx_chat_estado ON tbl_chat (cht_estado);