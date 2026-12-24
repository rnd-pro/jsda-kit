const LOCAL_ADDRESSES = [
  '127.0.0.1',
  '0.0.0.0',
  '::1',
  '::',
];

/**
 * @param {import('http').Server} server Listening server
 * @returns {String}
 */
export function getServerUrl(server) {
  let { address, port } = /** @type {import('net').AddressInfo} */ (server.address());
  return `http://${LOCAL_ADDRESSES.includes(address) ? 'localhost' : address}:${port}`;
}
