Attribute VB_Name = "ExportarCSVs"
Option Explicit

' Import this module into the workbook, then save the workbook as .xlsm.
' The macro exports every worksheet as a UTF-8 CSV separated by semicolons.
Public Sub Exportar_Todos_Los_CSV()
    Dim dialog As Object
    Dim folderPath As String
    Dim sheet As Worksheet
    Dim lastRow As Long
    Dim lastColumn As Long
    Dim values As Variant
    Dim rowIndex As Long
    Dim columnIndex As Long
    Dim lineText As String
    Dim csvText As String
    Dim exportedCount As Long
    Dim outputPath As String

    On Error GoTo ExportError

    Set dialog = Application.FileDialog(4) ' msoFileDialogFolderPicker
    dialog.Title = "Elegir carpeta para exportar los CSV"
    dialog.AllowMultiSelect = False
    If dialog.Show <> -1 Then Exit Sub
    folderPath = CStr(dialog.SelectedItems(1))

    Application.ScreenUpdating = False
    For Each sheet In ThisWorkbook.Worksheets
        ' LEEME is a guide worksheet, not a CSV table.
        If UCase$(sheet.Name) <> "LEEME" And Application.WorksheetFunction.CountA(sheet.Rows(1)) > 0 Then
            lastRow = sheet.Cells(sheet.Rows.Count, 1).End(-4162).Row ' xlUp
            lastColumn = sheet.Cells(1, sheet.Columns.Count).End(-4159).Column ' xlToLeft
            values = sheet.Range(sheet.Cells(1, 1), sheet.Cells(lastRow, lastColumn)).Value2
            csvText = ""

            For rowIndex = 1 To lastRow
                lineText = ""
                For columnIndex = 1 To lastColumn
                    If columnIndex > 1 Then lineText = lineText & ";"
                    lineText = lineText & CsvCellText(values(rowIndex, columnIndex))
                Next columnIndex
                csvText = csvText & lineText & vbCrLf
            Next rowIndex

            outputPath = folderPath & Application.PathSeparator & sheet.Name & ".csv"
            SaveUtf8Text outputPath, csvText
            exportedCount = exportedCount + 1
        End If
    Next sheet

    Application.ScreenUpdating = True
    MsgBox CStr(exportedCount) & " archivos CSV se exportaron en:" & vbCrLf & folderPath, vbInformation, "Exportacion terminada"
    Exit Sub

ExportError:
    Application.ScreenUpdating = True
    MsgBox "No se pudieron exportar los CSV: " & Err.Description, vbCritical, "Error de exportacion"
End Sub

Private Function CsvCellText(ByVal value As Variant) As String
    Dim textValue As String
    If IsError(value) Or IsEmpty(value) Or IsNull(value) Then
        textValue = ""
    Else
        textValue = CStr(value)
    End If

    If InStr(1, textValue, ";", vbBinaryCompare) > 0 _
        Or InStr(1, textValue, """", vbBinaryCompare) > 0 _
        Or InStr(1, textValue, vbCr, vbBinaryCompare) > 0 _
        Or InStr(1, textValue, vbLf, vbBinaryCompare) > 0 Then
        CsvCellText = Chr$(34) & Replace(textValue, Chr$(34), Chr$(34) & Chr$(34)) & Chr$(34)
    Else
        CsvCellText = textValue
    End If
End Function

Private Sub SaveUtf8Text(ByVal filePath As String, ByVal textValue As String)
    Dim stream As Object
    Set stream = CreateObject("ADODB.Stream")
    stream.Type = 2 ' adTypeText
    stream.Charset = "utf-8"
    stream.Open
    stream.WriteText textValue
    stream.SaveToFile filePath, 2 ' adSaveCreateOverWrite
    stream.Close
    Set stream = Nothing
End Sub
