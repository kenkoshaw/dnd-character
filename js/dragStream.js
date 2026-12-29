// Sends what I am dragging, a token or the ruler, to the other windows while it
// moves (campaigns/<cid>/drags/<sessionId>), and takes it away again afterwards.
import * as store from './store.js';
import { sessionId } from './session.js';
import { ctx } from './campaign.js';

const THROTTLE_MS = 100;

// record(at): what to write when it is at `at`
export function createDragStream(record) {
  const path = `campaigns/${ctx.cid}/drags/${sessionId}`;
  let lastWrite = 0;
  let pending = null; // timer for the newest place not yet sent
  return {
    // The drag begins. Presence cleanup: a killed tab must not leave a ghost ruler.
    begin: () => store.dropOnDisconnect(path),
    // At most one write per THROTTLE_MS, and the last place always goes out:
    // nothing follows a pointer held still to correct a stale ruler.
    send(at) {
      const write = () => { lastWrite = performance.now(); store.write(path, record(at)); };
      clearTimeout(pending);
      const wait = THROTTLE_MS - (performance.now() - lastWrite);
      if (wait <= 0) write();
      else pending = setTimeout(write, wait);
    },
    stop: () => clearTimeout(pending), // sends no more
    remove: () => store.del(path),
  };
}
