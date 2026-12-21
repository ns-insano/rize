Set fs = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
shell.CurrentDirectory = fs.GetParentFolderName(WScript.ScriptFullName)
If Not fs.FileExists("dist-electron\server.cjs") Then
  MsgBox "Run npm ci and npm run build in the Rize folder first.", 48, "Rize"
  WScript.Quit 1
End If
shell.Run "node dist-electron\server.cjs", 0, False
