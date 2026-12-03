import { app, BrowserWindow } from 'electron';
import path from 'path';
import { spawn, ChildProcess } from 'child_process';
import net from 'net';

let mainWindow: BrowserWindow | null = null;
let serverProcess: ChildProcess | null = null;

const PORT = 3000;

function waitForServer(port: number, timeout = 10000): Promise<void> {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const check = () => {
      const socket = net.createConnection({ port }, () => {
        socket.end();
        resolve();
      });
      socket.on('error', () => {
        if (Date.now() - start > timeout) {
          reject(new Error('Server start timeout'));
        } else {
          setTimeout(check, 400);
        }
      });
    };
    check();
  });
}

async function startBackendServer() {
  const serverScript = path.join(app.getAppPath(), 'server.ts');
  const tsxBin = path.join(
    app.getAppPath(),
    'node_modules',
    'tsx',
    'dist',
    'cli.mjs'
  );

  serverProcess = spawn(process.execPath, [tsxBin, serverScript], {
    cwd: app.getAppPath(),
    env: { ...process.env, PORT: String(PORT), NODE_ENV: 'production' },
    stdio: 'inherit',
  });

  try {
    await waitForServer(PORT, 15000);
  } catch {
    // server might already be up
  }
}

async function createWindow() {
  await startBackendServer();

  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    title: 'SENTEX AI',
    icon: path.join(app.getAppPath(), 'public', 'assets', 'aistudio', 'logo_original_same_shape_blue_e5137619.png'),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
    autoHideMenuBar: true,
  });

  await mainWindow.loadURL(`http://localhost:${PORT}`);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  createWindow().catch((err) => {
    console.error('Failed to create electron window:', err);
  });
});

app.on('window-all-closed', () => {
  if (serverProcess) {
    serverProcess.kill();
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('quit', () => {
  if (serverProcess) {
    serverProcess.kill();
  }
});
