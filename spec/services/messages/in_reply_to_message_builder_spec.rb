require 'rails_helper'

describe Messages::InReplyToMessageBuilder do
  let(:conversation) { create(:conversation) }
  let(:new_message) { build(:message, conversation: conversation) }

  def perform(in_reply_to: nil, in_reply_to_external_id: nil)
    described_class.new(message: new_message, in_reply_to: in_reply_to, in_reply_to_external_id: in_reply_to_external_id).perform
    new_message.content_attributes
  end

  context 'when in_reply_to points to an existing message' do
    let!(:replied) { create(:message, conversation: conversation, source_id: 'wamid.ABC') }

    it 'uses the message id and its source_id' do
      attrs = perform(in_reply_to: replied.id)

      expect(attrs[:in_reply_to]).to eq(replied.id)
      expect(attrs[:in_reply_to_external_id]).to eq('wamid.ABC')
    end
  end

  context 'when in_reply_to is not found but the external id matches' do
    let!(:replied) { create(:message, conversation: conversation, source_id: 'wamid.ABC') }

    it 'falls back to the external id' do
      attrs = perform(in_reply_to: replied.id + 1000, in_reply_to_external_id: 'wamid.ABC')

      expect(attrs[:in_reply_to]).to eq(replied.id)
      expect(attrs[:in_reply_to_external_id]).to eq('wamid.ABC')
    end
  end

  context 'when the external id matches the source_id exactly' do
    let!(:replied) { create(:message, conversation: conversation, source_id: 'wamid.ABC') }

    it 'links the replied message' do
      attrs = perform(in_reply_to_external_id: 'wamid.ABC')

      expect(attrs[:in_reply_to]).to eq(replied.id)
      expect(attrs[:in_reply_to_external_id]).to eq('wamid.ABC')
    end
  end

  context 'when the replied message was stored with the WAID: prefix (ChatMundi media echo)' do
    let!(:replied) { create(:message, conversation: conversation, source_id: 'WAID:3EB0CD160C7492AEEFFA12') }

    it 'matches a raw external id' do
      attrs = perform(in_reply_to_external_id: '3EB0CD160C7492AEEFFA12')

      expect(attrs[:in_reply_to]).to eq(replied.id)
      expect(attrs[:in_reply_to_external_id]).to eq('WAID:3EB0CD160C7492AEEFFA12')
    end

    it 'matches an external id that already carries the prefix' do
      attrs = perform(in_reply_to_external_id: 'WAID:3EB0CD160C7492AEEFFA12')

      expect(attrs[:in_reply_to]).to eq(replied.id)
    end
  end

  context 'when the replied message was stored without prefix and the external id carries it' do
    let!(:replied) { create(:message, conversation: conversation, source_id: '3EB0CD160C7492AEEFFA12') }

    it 'matches by stripping the prefix' do
      attrs = perform(in_reply_to_external_id: 'WAID:3EB0CD160C7492AEEFFA12')

      expect(attrs[:in_reply_to]).to eq(replied.id)
      expect(attrs[:in_reply_to_external_id]).to eq('3EB0CD160C7492AEEFFA12')
    end
  end

  context 'when the matching message belongs to another conversation' do
    before { create(:message, source_id: 'WAID:3EB0CD160C7492AEEFFA12') }

    it 'does not link it' do
      attrs = perform(in_reply_to_external_id: '3EB0CD160C7492AEEFFA12')

      expect(attrs[:in_reply_to]).to be_nil
      expect(attrs[:in_reply_to_external_id]).to eq('3EB0CD160C7492AEEFFA12')
    end
  end

  context 'when nothing is found' do
    it 'keeps the received external id and leaves in_reply_to nil' do
      attrs = perform(in_reply_to_external_id: 'id-que-nao-existe')

      expect(attrs[:in_reply_to]).to be_nil
      expect(attrs[:in_reply_to_external_id]).to eq('id-que-nao-existe')
    end

    it 'leaves both nil when only an unknown in_reply_to was given' do
      attrs = perform(in_reply_to: 999_999)

      expect(attrs[:in_reply_to]).to be_nil
      expect(attrs[:in_reply_to_external_id]).to be_nil
    end
  end

  context 'when no reply reference is given' do
    it 'does not touch content_attributes' do
      attrs = perform

      expect(attrs).not_to have_key(:in_reply_to)
      expect(attrs).not_to have_key(:in_reply_to_external_id)
    end
  end
end
