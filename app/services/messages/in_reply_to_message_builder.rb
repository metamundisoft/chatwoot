class Messages::InReplyToMessageBuilder
  # Prefixo do source_id dos "ecos" de mídia que o ChatMundi cria no Chatwoot depois de
  # enviar direto pela Evolution (attachment_service -> sendMedia -> _reflect_media). A
  # Evolution nunca grava o chatwootMessageId dessas mensagens, então quando o cliente cita
  # uma delas chega só in_reply_to_external_id com o id cru (sem "WAID:"); a busca exata não
  # encontrava nada e a citação sumia (ex.: msg 656423 citando a imagem 651493).
  WAID_PREFIX = 'WAID:'.freeze

  pattr_initialize [:message!, :in_reply_to!, :in_reply_to_external_id!]

  delegate :conversation, to: :message

  def perform
    set_in_reply_to_attribute if @in_reply_to.present? || @in_reply_to_external_id.present?
  end

  private

  def set_in_reply_to_attribute
    replied_message = in_reply_to_message

    # Sem mensagem encontrada, preserva o external id recebido em vez de zerá-lo, para não
    # perder a referência da mensagem citada.
    @message.content_attributes[:in_reply_to_external_id] = replied_message ? replied_message.source_id : @in_reply_to_external_id.presence
    @message.content_attributes[:in_reply_to] = replied_message&.id
  end

  def in_reply_to_message
    found = conversation.messages.find_by(id: @in_reply_to) if @in_reply_to.present?
    return found if found
    return if @in_reply_to_external_id.blank?

    conversation.messages.find_by(source_id: @in_reply_to_external_id) ||
      conversation.messages.where(source_id: waid_variants).order(:id).first
  end

  # Variações do external id com e sem o prefixo "WAID:".
  def waid_variants
    raw_id = @in_reply_to_external_id.to_s.delete_prefix(WAID_PREFIX)
    [raw_id, "#{WAID_PREFIX}#{raw_id}"]
  end
end
