const { contextBridge, ipcRenderer, webUtils } = require("electron");
contextBridge.exposeInMainWorld("api", {
  call: (op, ...args) => {
    if (op === "add" || op === "find")
      return ipcRenderer.invoke("api", op, args[0]);
    return ipcRenderer.invoke("api", op, ...args);
  },
  listen: (f) => ipcRenderer.on("refresh", () => f()),
  drop: (files) =>
    ipcRenderer.invoke(
      "api",
      "add",
      null,
      files.map((f) => webUtils.getPathForFile(f)),
    ),
});
