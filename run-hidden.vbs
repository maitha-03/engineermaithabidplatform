' Starts ENGINEER MAITHA JOB BID PLATFORM in the background (no window).
' Output goes to data\server.log. Open http://localhost:4000 to use it.
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
sh.CurrentDirectory = dir
If Not fso.FolderExists(dir & "\data") Then fso.CreateFolder(dir & "\data")
node = sh.ExpandEnvironmentStrings("%LOCALAPPDATA%") & "\Programs\node-v22.11.0-win-x64\node.exe"
If Not fso.FileExists(node) Then node = "node"
sh.Run "cmd /c """"" & node & """ server\index.js >> data\server.log 2>&1""", 0, False
