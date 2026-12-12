'use strict';
const assert = require('node:assert/strict');
const { bedrockVersion, netherRequire, installNetworkSettingsCompat } = require('./protocol-compat');
const { createSerializer, createDeserializer } = netherRequire('./transforms/serializer');
const { defaultOptions } = netherRequire('./options');
assert.equal(defaultOptions.version, '1.26.70');
assert.equal(defaultOptions.protocolVersion, 2259);
assert.equal(bedrockVersion, '1.26.70');
const serializer = createSerializer(bedrockVersion);
const parser = createDeserializer(bedrockVersion);
let packets = 0;
function roundtrip(name, params) {
  const buffer = serializer.createPacketBuffer({name, params});
  const decoded = parser.parsePacketBuffer(buffer);
  assert.equal(decoded.data.name, name);
  if (name === 'start_game') {
    assert.equal(decoded.data.params.engine, bedrockVersion);
    assert.deepEqual(params.block_pallette_checksum, [0, 0]);
    const checksum = decoded.data.params.block_pallette_checksum;
    assert.equal(BigInt(checksum.toString()), 0n);
  }
  assert.deepEqual(serializer.createPacketBuffer(decoded.data), buffer);
  packets++;
}
roundtrip('transfer', {server_address:'namazusmp.mcxs.jp',port:19132,reload_world:false,gatherings_configuration:undefined});
roundtrip('resource_packs_info', {must_accept:false,has_addons:false,has_scripts:false,disable_vibrant_visuals:false,world_template:{uuid:'',version:''},texture_packs:[]});
roundtrip('resource_pack_stack', {must_accept:false,resource_packs:[],game_version:'*',experiments:[],experiments_previously_used:false,has_editor_packs:false});
require('bedrock-portal/dist/common/start_game').sendStartGame({write: roundtrip});
console.log(`PASS: 26.70 codec compiles; ${packets} join/transfer packets round-trip`);
if (process.argv.includes('--server')) {
  const { BedrockPortal } = require('bedrock-portal');
  const portal = new BedrockPortal({ ip: 'namazusmp.mcxs.jp', port: 19132, world: { version: bedrockVersion } });
  const { server } = portal;
  assert.equal(server.options.protocolVersion, 2259);
  assert.equal(server.options.version, bedrockVersion);

  // Xbox clients read the session metadata before opening a game connection.
  portal.host.profile = { xuid: '123456789' };
  portal.host.connectionId = 'test-connection';
  portal.session.pmsgId = 'test-payload';
  const advertised = portal.createSessionBody().properties.custom;
  assert.equal(advertised.version, bedrockVersion);
  assert.equal(advertised.protocol, server.options.protocolVersion);
  console.log('PASS: Xbox session advertises Bedrock 1.26.70 / protocol 2259');
  installNetworkSettingsCompat(server);

  const sent = [];
  const connection = { reliable: { isOpen: () => true }, write: (batch) => sent.push(batch) };
  server.onOpenConnection(connection);
  const client = server.clients.get(connection);
  const request = serializer.createPacketBuffer({
    name: 'request_network_settings',
    params: { client_protocol: 2259 },
  });
  client.readPacket(request);
  assert.equal(sent.length, 1);
  const { Framer } = netherRequire('./transforms/framer');
  const [response] = Framer.getPackets(sent[0]);
  const settings = parser.parsePacketBuffer(response).data;
  assert.equal(settings.name, 'network_settings');
  assert.equal(settings.params.sctp_recovery_profile, 'default');
  assert.equal(response.at(-1), 0);
  assert.equal(client.compressionReady, true);
  console.log('PASS: actual BedrockPortal constructor and 2259 network settings handshake (mock transport)');
}
