require 'rails_helper'

describe Whatsapp::ReauthorizationService do
  let(:account) { create(:account) }
  let(:waba_id) { 'waba_9907' }
  let(:portfolio_id) { 'portfolio_1234' }
  let(:whatsapp_channel) do
    create(:channel_whatsapp, account: account, phone_number: '+5581999998888', provider: 'whatsapp_cloud',
                              provider_config: { 'api_key' => 'old_token', 'phone_number_id' => 'old_phone_id',
                                                 'business_account_id' => waba_id, 'source' => 'embedded_signup' },
                              validate_provider_config: false, sync_templates: false)
  end
  let(:inbox) { whatsapp_channel.inbox }
  let(:phone_info) { { phone_number: '+5581999998888', business_name: 'Agencia Teste' } }

  before do
    # A Graph API so tem message_templates na WABA; no portfolio (Business Manager) falha.
    stub_request(:get, %r{graph\.facebook\.com/v14\.0/#{waba_id}/message_templates}).to_return(status: 200, body: '{"data":[]}')
    stub_request(:get, %r{graph\.facebook\.com/v14\.0/#{portfolio_id}/message_templates}).to_return(status: 400, body: '{}')
  end

  it 'grava business_account_id com o waba_id mesmo quando o portfolio e diferente' do
    channel = described_class.new(account: account, inbox_id: inbox.id, phone_number_id: 'new_phone_id', waba_id: waba_id)
                             .perform('new_token', phone_info)

    channel.reload
    expect(channel.provider_config['business_account_id']).to eq(waba_id)
    expect(channel.provider_config['business_account_id']).not_to eq(portfolio_id)
    expect(channel.provider_config['api_key']).to eq('new_token')
    expect(channel.provider_config['phone_number_id']).to eq('new_phone_id')
    expect(inbox.reload.name).to eq('Agencia Teste')
    expect(a_request(:get, %r{/#{portfolio_id}/message_templates})).not_to have_been_made
  end

  it 'recusa numero diferente do canal' do
    expect do
      described_class.new(account: account, inbox_id: inbox.id, phone_number_id: 'new_phone_id', waba_id: waba_id)
                     .perform('new_token', phone_info.merge(phone_number: '+5511000000000'))
    end.to raise_error(StandardError, /Phone number mismatch/)
  end

  context 'with EmbeddedSignupService and portfolio != WABA' do
    let(:params) { { code: 'code', business_id: portfolio_id, waba_id: waba_id, phone_number_id: 'new_phone_id' } }

    before do
      allow(Whatsapp::TokenExchangeService).to receive(:new).and_return(instance_double(Whatsapp::TokenExchangeService, perform: 'new_token'))
      allow(Whatsapp::PhoneInfoService).to receive(:new).and_return(instance_double(Whatsapp::PhoneInfoService, perform: phone_info))
      allow(Whatsapp::TokenValidationService).to receive(:new).and_return(instance_double(Whatsapp::TokenValidationService, perform: true))
      allow_any_instance_of(Channel::Whatsapp).to receive(:setup_webhooks).and_return(true) # rubocop:disable RSpec/AnyInstance
    end

    it 'reautoriza sem record_invalid e mantem a WABA' do
      channel = Whatsapp::EmbeddedSignupService.new(account: account, params: params, inbox_id: inbox.id).perform

      expect(channel.reload.provider_config['business_account_id']).to eq(waba_id)
    end
  end
end
