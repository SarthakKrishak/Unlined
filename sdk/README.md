# Unlined SDK

Puts the [Unlined](https://unlined.imaginum.in) whiteboard into your own app. Changes travel over the connection your app already has, so there is no extra server, account or key.

```js
import { createBoard, webSocketChannel } from 'unlined-sdk';

const board = await createBoard({
  container: '#whiteboard',
  user: { id: 'u1', name: 'Asha' },
  channel: webSocketChannel(socket),
});
```

The guide, with recipes for meetings, React, Socket.IO, WebRTC and LiveKit: https://unlined.imaginum.in/docs/
