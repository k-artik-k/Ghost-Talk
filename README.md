# GhostTalk

**A private room for two. Nothing stays.**

GhostTalk is a minimal, privacy-focused text chat platform designed for temporary and anonymous conversations between exactly two people. There are no accounts, no profiles, no media, and no permanent chat history. Two people enter a room, they talk, and when the room closes, everything disappears permanently.

---

## Table of Contents

- [Philosophy](#philosophy)
- [Features](#features)
- [Tech Stack](#tech-stack)
- [Project Structure](#project-structure)
- [Getting Started](#getting-started)
- [How It Works](#how-it-works)
- [Room Lifecycle](#room-lifecycle)
- [Privacy Features](#privacy-features)
- [WebSocket Events](#websocket-events)
- [Design System](#design-system)
- [Configuration](#configuration)
- [Deployment](#deployment)
- [Limitations](#limitations)
- [License](#license)

---

## Philosophy

Modern messaging platforms collect data, require accounts, store conversations indefinitely, and are designed to keep users engaged through notifications, reactions, media, and threads. GhostTalk rejects all of that.

The core principles are:

- **Ephemeral by design.** Messages exist only in server memory during an active session. Nothing is written to disk. Nothing persists.
- **Anonymous by default.** No accounts, no emails, no phone numbers. Users are assigned random temporary usernames when they enter a room.
- **Minimal by intention.** Text only. No media, no file attachments, no reactions, no threads, no message editing, no read receipts. Just conversation.
- **Private by architecture.** Rooms are locked to exactly two participants. When both leave, the room and all its messages are destroyed.

---

## Features

### Room Management
- Create a private room with a unique 6-digit code
- Optionally protect rooms with a password
- Share rooms via a direct join link, QR code, or manual code entry
- Rooms are locked once two users join -- no additional users can enter
- Either user can end the room at any time, immediately disconnecting both participants

### Chat
- Real-time text messaging via WebSocket connections
- Random temporary usernames in the format `adjective-noun-number` (e.g., `silent-fox-381`, `gray-owl-192`)
- Typing indicator shows when the other person is composing a message
- Messages are strictly linear -- no threads, no replies, no branching
- Character limit of 1000 characters per message
- HTML and script injection is sanitized on both client and server

### Message Auto-Destruction
- **When both leave** (default): Messages are destroyed when the room closes
- **5 minutes**: Messages older than 5 minutes are automatically deleted
- **30 minutes**: Messages older than 30 minutes are automatically deleted
- **1 hour**: Messages older than 1 hour are automatically deleted

### Privacy Protections
- Tab blur overlay: Chat content is blurred when the browser tab loses focus
- Screenshot detection: A privacy reminder is shown when PrintScreen or common screenshot shortcuts are detected
- Clipboard monitoring: A reminder is displayed when text is copied from the chat area
- Context menu is disabled within the chat message area
- Text selection is disabled on chat messages via CSS
- Idle rooms automatically expire after 2 hours of inactivity

### Security
- All user input is sanitized to prevent cross-site scripting
- Messages are validated for type and length on the server
- Rate limiting on room creation prevents abuse (5 rooms per IP per minute)
- Room codes are guaranteed to be unique within active sessions
- Rooms strictly enforce a maximum of two participants

---

## Tech Stack

| Layer    | Technology                     |
|----------|-------------------------------|
| Backend  | Node.js, Express              |
| Realtime | Socket.IO (WebSocket)         |
| Frontend | Vanilla HTML, CSS, JavaScript |
| QR Codes | `qrcode` npm package          |
| Fonts    | Google Fonts (Inter, JetBrains Mono) |

There are no frontend frameworks, no build steps, and no transpilation. The frontend is served as static files by Express.

---

## Project Structure

```
ghosttalk/
  server.js              -- Express server, Socket.IO event handlers, room management
  package.json           -- Dependencies and scripts
  .gitignore             -- Git ignore rules
  public/
    index.html           -- Landing page
    create.html          -- Room creation page
    join.html            -- Room join page
    chat.html            -- Chat room interface
    css/
      style.css          -- Complete design system and all page styles
    js/
      utils.js           -- Shared helper functions (toast, clipboard, sanitize)
      create.js          -- Room creation client logic
      join.js            -- Room join client logic
      chat.js            -- Chat interface logic and privacy features
```

### File Details

**server.js**
The entire backend in a single file. Handles HTTP routing, Socket.IO event management, room lifecycle (create, join, rejoin, leave, end), username generation, message sanitization, auto-destruct timers, and idle room expiration. All room and message data is stored in a JavaScript `Map` in memory -- nothing touches a database or filesystem.

**public/index.html**
The landing page. Displays the GhostTalk logo, tagline, two primary action buttons (Create Room and Join Room), a brief explanation of the platform, and feature indicator pills.

**public/create.html and public/js/create.js**
The room creation flow. Allows optionally setting a password and selecting a message auto-destruct timer. After creation, displays the 6-digit room code, a QR code, and buttons to copy the join link or room code. Shows a waiting indicator until the second user joins.

**public/join.html and public/js/join.js**
The room join flow. Presents six individual digit input boxes for the room code with auto-advance behavior and paste support. Supports pre-filling the code from a URL query parameter for link-based joins. Includes an optional password field.

**public/chat.html and public/js/chat.js**
The chat interface. Renders messages in real time with distinct bubble styles for each user. Handles typing indicators, character count, auto-resizing textarea, and all privacy features (tab blur, screenshot detection, clipboard monitoring). Manages Socket.IO reconnection across page navigations using a grace period system.

**public/css/style.css**
A complete design system built on CSS custom properties. Defines the monochrome color palette, typography, animations, and responsive layouts for all four pages. Includes styles for the blur overlay, toast notifications, message bubbles, form elements, and all interactive components.

**public/js/utils.js**
Shared utility functions used across pages: input sanitization, clipboard copy with fallback, toast notification rendering, and timestamp formatting.

---

## Getting Started

### Prerequisites

- Node.js version 16 or higher
- npm (included with Node.js)

### Installation

```bash
git clone https://github.com/k-artik-k/Ghost-Talk.git
cd Ghost-Talk
npm install
```

### Running Locally

```bash
node server.js
```

The server starts on port 3000 by default. Open `http://localhost:3000` in your browser.

### Testing the Chat Flow

1. Open `http://localhost:3000` in your browser
2. Click **Create Room**
3. Optionally set a password and select a timer, then click **Create Room**
4. Copy the room code or join link
5. Open a second browser tab (or a different browser)
6. Navigate to the join link, or go to `http://localhost:3000/join.html` and enter the code
7. Both tabs should now be in the same chat room
8. Send messages from either tab

---

## How It Works

### Architecture Overview

```
Browser Tab A                    Server (Node.js)                Browser Tab B
     |                               |                               |
     |--- create-room -------------->|                               |
     |<-- room-created (code) -------|                               |
     |                               |                               |
     |                               |<------ join-room (code) ------|
     |                               |------- room-joined ---------->|
     |<-- peer-joined ---------------|                               |
     |                               |                               |
     |--- chat-message (text) ------>|                               |
     |                               |------- chat-message --------->|
     |<-- chat-message --------------|                               |
     |                               |                               |
     |--- end-room ----------------->|                               |
     |<-- room-ended ----------------|------- room-ended ----------->|
```

### Page Navigation and Reconnection

Each page in GhostTalk creates its own Socket.IO connection. When a user navigates from the create or join page to the chat page, the previous socket disconnects and a new one connects. To prevent the room from being destroyed during this transition, the server implements a **10-second disconnect grace period**.

When a socket disconnects, the server waits 10 seconds before removing the user from the room. If the user reconnects within that window (via the `rejoin-room` event on the new socket), the pending removal is cancelled and the user's socket ID is updated. This allows seamless page navigation without losing the room session.

The server distinguishes between a new user joining (`peer-joined` event, shown as a system message) and a user reconnecting after page navigation (`peer-reconnected` event, handled silently).

---

## Room Lifecycle

```
1. CREATED       User clicks "Create Room" -> room stored in memory, 6-digit code generated
2. WAITING       Creator sees sharing options, waits for second user
3. LOCKED        Second user joins -> room is locked, no more participants allowed
4. ACTIVE        Both users are in the chat, messages flow in real time
5. DEGRADED      One user disconnects -> 10-second grace period starts
6. DESTROYED     Both users leave, or either user clicks "End Room" -> room and messages deleted
```

Rooms are also destroyed automatically after 2 hours of inactivity, regardless of user activity.

---

## Privacy Features

### Tab Blur Overlay
When the browser tab loses focus (user switches to another window or tab), a full-screen blur overlay covers the chat interface. This prevents someone nearby from reading the conversation while the user is looking elsewhere. The overlay is removed when the user clicks on it or returns to the tab.

### Screenshot Detection
GhostTalk detects the PrintScreen key and common screenshot shortcuts (Cmd+Shift+3, Cmd+Shift+4 on macOS). When detected, a toast notification reminds the user that the conversation is private and temporary. This cannot prevent screenshots entirely but serves as a deterrent and reminder.

### Clipboard Monitoring
When text is copied from anywhere on the chat page, a toast notification reminds the user that conversations are temporary. This is a behavioral nudge, not a technical prevention.

### Context Menu Disabled
Right-clicking within the chat message area is intercepted and prevented to make casual copying slightly more difficult.

### Text Selection Disabled
CSS rules disable text selection on the message display area. The input field remains selectable for typing purposes.

### Ephemeral Storage
All room and message data exists only in the Node.js process memory. There is no database, no file logging, and no persistence layer of any kind. When the server process stops, all data is gone. When a room is destroyed, its messages are removed from the in-memory map and become eligible for garbage collection.

---

## WebSocket Events

### Client to Server

| Event          | Payload                          | Description                                    |
|----------------|----------------------------------|------------------------------------------------|
| `create-room`  | `{ password?, timer? }`          | Request to create a new room                   |
| `join-room`    | `{ code, password? }`           | Request to join an existing room               |
| `rejoin-room`  | `{ code, username }`            | Reconnect to a room after page navigation      |
| `chat-message` | `{ text }`                      | Send a text message to the room                |
| `typing`       | --                              | Notify peer that the user is typing            |
| `stop-typing`  | --                              | Notify peer that the user stopped typing       |
| `end-room`     | --                              | Force-end the room for both participants       |

### Server to Client

| Event              | Payload                              | Description                                        |
|--------------------|--------------------------------------|----------------------------------------------------|
| `room-created`     | `{ code, username, link }`           | Room successfully created                          |
| `room-joined`      | `{ code, username, peerUsername? }`   | Successfully joined or rejoined a room             |
| `peer-joined`      | `{ peerUsername }`                   | A new user joined the room (first time)            |
| `peer-reconnected` | `{ peerUsername }`                   | A user reconnected after page navigation (silent)  |
| `peer-left`        | `{ username }`                      | The other user left the room                       |
| `chat-message`     | `{ id, username, text, timestamp }`  | A message was sent in the room                     |
| `typing`           | `{ username }`                      | The other user is typing                           |
| `stop-typing`      | `{ username }`                      | The other user stopped typing                      |
| `room-ended`       | `{ reason }`                        | The room has been ended                            |
| `messages-cleared` | `{ remaining }`                     | Messages were auto-deleted by timer                |
| `error-msg`        | `{ message }`                       | An error occurred                                  |

---

## Design System

GhostTalk uses a monochrome palette designed to feel quiet and private without being harsh.

### Color Palette

| Token             | Hex       | Usage                         |
|-------------------|-----------|-------------------------------|
| `--bg-primary`    | `#0E0E0E` | Page background               |
| `--bg-surface`    | `#161616` | Chat panel, cards             |
| `--bg-elevated`   | `#1F1F1F` | Secondary surfaces, inputs    |
| `--border`        | `#242424` | Divider lines                 |
| `--bubble-self`   | `#EDEDED` | User's own message bubbles    |
| `--bubble-peer`   | `#2A2A2A` | Peer's message bubbles        |
| `--text-primary`  | `#F0F0F0` | Primary text                  |
| `--text-secondary`| `#A8A8A8` | Secondary text, accents       |
| `--text-muted`    | `#666666` | Muted text, placeholders      |
| `--text-dark`     | `#111111` | Text on light bubbles         |

### Typography

- **Body text**: Inter (Google Fonts)
- **Code and room codes**: JetBrains Mono (Google Fonts)

### Animations

Animations are intentionally minimal:
- `fadeInUp`: Used for message appearance (0.25s ease)
- `pulse`: Used for typing indicator dots and waiting indicator
- `slideDown`: Used for toast notifications

---

## Configuration

The server accepts the following environment variables:

| Variable   | Default                    | Description                |
|------------|----------------------------|----------------------------|
| `PORT`     | `3000`                     | HTTP server port           |
| `BASE_URL` | `http://localhost:{PORT}`  | Base URL for generated links and QR codes |

Example:

```bash
PORT=8080 BASE_URL=https://ghosttalk.example.com node server.js
```

---

## Deployment

GhostTalk requires a Node.js server with WebSocket support. It **cannot** be hosted on static platforms like GitHub Pages or Netlify.

### Recommended Platforms

| Platform     | WebSocket Support | Free Tier | Notes                          |
|--------------|-------------------|-----------|--------------------------------|
| Render       | Yes               | Yes       | Auto-deploy from GitHub        |
| Railway      | Yes               | Trial     | One-click deploy               |
| Fly.io       | Yes               | Yes       | Good global distribution       |
| Glitch       | Yes               | Yes       | Instant deploy, browser IDE    |
| DigitalOcean | Yes               | No        | Full server control            |

### Render Deployment (Recommended)

1. Push your code to GitHub
2. Create a new Web Service on Render
3. Connect your GitHub repository
4. Set the build command to `npm install`
5. Set the start command to `node server.js`
6. Set the `BASE_URL` environment variable to your Render URL
7. Deploy

---

## Limitations

- **No persistent storage.** If the server restarts, all active rooms and messages are lost. This is intentional.
- **No end-to-end encryption.** Messages are transmitted via Socket.IO and exist briefly in server memory. For true E2E encryption, the Web Crypto API could be added in a future version.
- **Screenshot prevention is limited.** Browsers do not provide reliable APIs to block screenshots. The protections are behavioral reminders, not technical guarantees.
- **Single server only.** The in-memory room storage does not support horizontal scaling across multiple server instances. For multi-server deployments, a shared memory store like Redis would be needed.
- **No message persistence across page refreshes on the chat page.** If a user refreshes the chat page, their local message display is cleared. Messages that arrive after the reconnection will appear, but previous messages are not re-sent from the server.

---

## License

MIT
