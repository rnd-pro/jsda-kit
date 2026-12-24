import net from 'net';
import { once } from 'events';

/**
 * macOS lets two servers share a port on different addresses. Then `localhost` can open the other one.
 * @param {Number} port
 * @returns {Promise<Boolean>}
 */
export async function isPortBusy(port) {
  let socket = net.connect(port, 'localhost');
  try {
    await once(socket, 'connect');
    return true;
  } catch {
    return false;
  } finally {
    socket.destroy();
  }
}
