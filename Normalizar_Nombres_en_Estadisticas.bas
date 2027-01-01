Attribute VB_Name = "NormalizarNombres"
Option Explicit

'===============================================================================
' PROCEDIMIENTO PRINCIPAL: Normalizar_Nombres_en_Estadisticas
' OBJETIVO:
'   Completar los nombres normalizados en dos archivos CSV seleccionados por el
'   usuario, consultando la tabla BASE_de_JUGADORES de este libro.
'
' ARCHIVOS Y COLUMNAS:
'   - jugadores.csv: Jugador -> Jugador_normalizado
'   - partidas.csv:  moderador -> moderador_normalizado
'
' FUNCIONAMIENTO:
'   1. Comprueba que la tabla base no tenga valores duplicados.
'   2. Pide las rutas de ambos CSV y valida sus nombres.
'   3. Construye un mapa desde Jugador Normalizado y las columnas Alias*.
'   4. Llama a ProcesarCSV para completar y guardar cada archivo.
'   5. Informa los valores que no encontraron coincidencia.
'
' IMPORTANTE:
'   BASE_de_JUGADORES se consulta, pero no se modifica. Los CSV se guardan
'   sobre los mismos archivos que el usuario seleccionó.
'===============================================================================
Sub Normalizar_Nombres_en_Estadisticas()
    Dim base As ListObject, a As ListColumn
    Dim rutaJugadores As Variant, rutaPartidas As Variant
    Dim d As Object, alertas As Boolean, i As Long
    Dim jugador As String, norm As String, detalle As String, detallePartidas As String
    On Error GoTo fallo

    ' Encontrar la tabla propia y detener el proceso si contiene duplicados.
    Set base = ThisWorkbook.Worksheets("Base de Jugadores").ListObjects("BASE_de_JUGADORES")
    If Verificar_Valores_Repetidos_en_tabla() Then Exit Sub

    ' Pedir ambos archivos antes de empezar a modificarlos.
    rutaPartidas = Application.GetOpenFilename("Archivos CSV (*.csv),*.csv", , "Seleccione partidas.csv")
    If VarType(rutaPartidas) = vbBoolean Then
        If rutaPartidas = False Then Exit Sub
    End If
    If LCase$(NombreArchivo(CStr(rutaPartidas))) <> "partidas.csv" Then
        MsgBox "Seleccione el archivo llamado partidas.csv.", vbExclamation
        Exit Sub
    End If

    rutaJugadores = Application.GetOpenFilename("Archivos CSV (*.csv),*.csv", , "Seleccione jugadores.csv")
    If VarType(rutaJugadores) = vbBoolean Then
        If rutaJugadores = False Then Exit Sub
    End If
    If LCase$(NombreArchivo(CStr(rutaJugadores))) <> "jugadores.csv" Then
        MsgBox "Seleccione el archivo llamado jugadores.csv.", vbExclamation
        Exit Sub
    End If
    ' Crear mapa de nombre o alias a nombre normalizado. La tabla base solo se lee.
    Set d = CreateObject("Scripting.Dictionary")
    d.CompareMode = vbTextCompare
    For i = 1 To base.ListRows.Count
        norm = Trim$(CStr(base.ListColumns("Jugador Normalizado").DataBodyRange.Cells(i, 1).Value))
        If norm <> "" Then d(norm) = norm
        For Each a In base.ListColumns
            If LCase$(Left$(a.Name, 5)) = "alias" Then
                jugador = Trim$(CStr(a.DataBodyRange.Cells(i, 1).Value))
                If jugador <> "" And norm <> "" Then d(jugador) = norm
            End If
        Next a
    Next i

    ' Procesar los CSV en el mismo orden en que se solicitaron.
    alertas = Application.DisplayAlerts
    detallePartidas = ProcesarCSV(CStr(rutaPartidas), "moderador", "moderador_normalizado", d)
    If Left$(detallePartidas, 6) = "ERROR:" Then
        detalle = detallePartidas
        GoTo falloConDetalle
    End If
    detalle = ProcesarCSV(CStr(rutaJugadores), "Jugador", "Jugador_normalizado", d)
    If Left$(detalle, 6) = "ERROR:" Then GoTo falloConDetalle
    MsgBox "Proceso completado. Se guardaron los dos CSV." & vbCrLf & vbCrLf & detallePartidas & vbCrLf & vbCrLf & detalle, vbInformation, "Normalización finalizada"
    Exit Sub

falloConDetalle:
    MsgBox Mid$(detalle, 7), vbCritical, "Error"
    Exit Sub
fallo:
    On Error Resume Next
    Application.DisplayAlerts = alertas
    On Error GoTo 0
    MsgBox "No se pudo completar el proceso: " & Err.Description, vbCritical, "Error"
End Sub

'===============================================================================
' FUNCIÓN AUXILIAR: ProcesarCSV
' OBJETIVO:
'   Abrir un CSV, encontrar las columnas indicadas, normalizar sus filas usando
'   el diccionario recibido y guardar el resultado sobre el mismo archivo.
'
' PARÁMETROS:
'   ruta              Ruta completa del CSV seleccionado.
'   encabezadoEntrada Columna cuyo texto se debe buscar en el mapa.
'   encabezadoSalida  Columna donde se escribe el nombre normalizado.
'   mapa              Diccionario nombre/alias -> nombre normalizado.
'
' RESULTADO:
'   Devuelve un resumen con los valores sin coincidencia. Devuelve un texto que
'   comienza con ERROR: si falta una columna o no se puede procesar el archivo.
'===============================================================================
Private Function ProcesarCSV(ByVal ruta As String, ByVal encabezadoEntrada As String, ByVal encabezadoSalida As String, ByVal mapa As Object) As String
    Dim libro As Workbook, hoja As Worksheet, faltan As Object, ultimaCelda As Range
    Dim cEntrada As Long, cSalida As Long, ultimaCol As Long, ultimaFila As Long
    Dim i As Long, j As Long, encabezado As String, valor As String, separador As String
    Dim clave As Variant, detalle As String, alertas As Boolean, fieldInfo As Variant, rutaTemporal As String, fso As Object
    On Error GoTo fallo
    alertas = Application.DisplayAlerts

    ' Detectar el delimitador del CSV y pedirle a Excel que lo separe en columnas.
separador = DetectarSeparadorCSV(ruta)
    fieldInfo = CrearFieldInfoCSV(ruta, separador)
    Workbooks.OpenText Filename:=ruta, Origin:=65001, StartRow:=1, DataType:=xlDelimited, _
        TextQualifier:=xlTextQualifierDoubleQuote, ConsecutiveDelimiter:=False, _
        Tab:=False, Semicolon:=(separador = ";"), Comma:=(separador = ","), _
        Space:=False, Other:=False, FieldInfo:=fieldInfo, Local:=True
    Set libro = ActiveWorkbook
    Set hoja = libro.Worksheets(1)
    ultimaCol = hoja.Cells(1, hoja.Columns.Count).End(xlToLeft).Column
    ' Algunas instalaciones de Excel pueden ignorar el delimitador al abrir.
    ' Si toda la línea quedó en la primera celda, dividir la columna A explícitamente.
    If ultimaCol = 1 And (InStr(1, CStr(hoja.Cells(1, 1).Value), ",") > 0 Or InStr(1, CStr(hoja.Cells(1, 1).Value), ";") > 0) Then
        hoja.Columns(1).TextToColumns Destination:=hoja.Cells(1, 1), DataType:=xlDelimited, _
            TextQualifier:=xlTextQualifierDoubleQuote, ConsecutiveDelimiter:=False, _
            Tab:=False, Semicolon:=(separador = ";"), Comma:=(separador = ","), _
            Space:=False, Other:=False, FieldInfo:=fieldInfo
        ultimaCol = hoja.Cells(1, hoja.Columns.Count).End(xlToLeft).Column
    End If
    For j = 1 To ultimaCol
        encabezado = LCase$(Trim$(CStr(hoja.Cells(1, j).Value)))
        encabezado = Replace(encabezado, ChrW(&HFEFF), "")
        encabezado = Replace(encabezado, Chr$(34), "")
        If encabezado = LCase$(encabezadoEntrada) Then cEntrada = j
        If encabezado = LCase$(encabezadoSalida) Then cSalida = j
    Next j
    If cEntrada = 0 Or cSalida = 0 Then
        libro.Close SaveChanges:=False
        ProcesarCSV = "ERROR: " & NombreArchivo(ruta) & " debe tener las columnas " & encabezadoEntrada & " y " & encabezadoSalida & " en la primera fila."
        Exit Function
    End If

    ' Completar coincidencias y registrar cada valor que no se encontró.
    Set faltan = CreateObject("Scripting.Dictionary")
    faltan.CompareMode = vbTextCompare
    Set ultimaCelda = hoja.Cells.Find(What:="*", After:=hoja.Cells(1, 1), LookIn:=xlFormulas, _
        LookAt:=xlPart, SearchOrder:=xlByRows, SearchDirection:=xlPrevious, MatchCase:=False)
    If ultimaCelda Is Nothing Then
        ultimaFila = 1
    Else
        ultimaFila = ultimaCelda.Row
    End If
    For i = 2 To ultimaFila
        valor = Trim$(CStr(hoja.Cells(i, cEntrada).Value))
        If valor <> "" Then
            If mapa.Exists(valor) Then
                hoja.Cells(i, cSalida).Value = mapa(valor)
            ElseIf Trim$(CStr(hoja.Cells(i, cSalida).Value)) = "" Then
                If faltan.Exists(valor) Then
                    faltan(valor) = faltan(valor) & ", " & i
                Else
                    faltan.Add valor, "fila " & i
                End If
            End If
        End If
    Next i

    ' Guardar el CSV seleccionado y cerrar el libro temporal.
    alertas = Application.DisplayAlerts
    Application.DisplayAlerts = False
    rutaTemporal = ruta & ".normalizando.tmp"
    GuardarCSVConSeparador hoja, rutaTemporal, ultimaFila, ultimaCol, ";"
    Application.DisplayAlerts = alertas
    libro.Close SaveChanges:=False
    Set libro = Nothing
    Set fso = CreateObject("Scripting.FileSystemObject")
    fso.CopyFile rutaTemporal, ruta, True
    fso.DeleteFile rutaTemporal, True

    If faltan.Count > 0 Then
        detalle = "Filas de " & NombreArchivo(ruta) & " sin coincidencia:" & vbCrLf
        For Each clave In faltan.Keys
            detalle = detalle & "• " & clave & " (" & faltan(clave) & ")" & vbCrLf
        Next clave
    Else
        detalle = NombreArchivo(ruta) & ": todas las filas con nombre tuvieron coincidencia."
    End If
    ProcesarCSV = detalle
    Exit Function
fallo:
    On Error Resume Next
    Application.DisplayAlerts = alertas
    If Not libro Is Nothing Then libro.Close SaveChanges:=False
    On Error GoTo 0
    ProcesarCSV = "ERROR: " & Err.Description
End Function

'===============================================================================
' FUNCIÓN AUXILIAR: DetectarSeparadorCSV
' OBJETIVO:
'   Leer la primera línea del CSV y decidir si sus campos están separados por
'   comas o punto y coma. Los delimitadores dentro de texto entre comillas se
'   ignoran para evitar una detección incorrecta.
'===============================================================================
'===============================================================================
' FUNCION AUXILIAR: CrearFieldInfoCSV
' Configura las columnas como texto para conservar los valores originales.
'===============================================================================
Private Function CrearFieldInfoCSV(ByVal ruta As String, ByVal separador As String) As Variant
    Dim numeroArchivo As Integer, encabezado As String, comillas As Boolean
    Dim i As Long, nCampos As Long, caracter As String, info() As Variant
    numeroArchivo = FreeFile
    Open ruta For Input As #numeroArchivo
    Line Input #numeroArchivo, encabezado
    Close #numeroArchivo
    nCampos = 1
    For i = 1 To Len(encabezado)
        caracter = Mid$(encabezado, i, 1)
        If caracter = """" Then
            comillas = Not comillas
        ElseIf caracter = separador And Not comillas Then
            nCampos = nCampos + 1
        End If
    Next i
    ReDim info(0 To nCampos - 1)
    For i = 0 To nCampos - 1
        info(i) = Array(i + 1, xlTextFormat)
    Next i
    CrearFieldInfoCSV = info
End Function

'===============================================================================
' SUBRUTINA: GuardarCSVConSeparador
' Escribe el archivo con el delimitador indicado y codificacion UTF-8.
'===============================================================================
Private Sub GuardarCSVConSeparador(ByVal hoja As Worksheet, ByVal ruta As String, ByVal ultimaFila As Long, ByVal ultimaCol As Long, ByVal separador As String)
    Dim flujo As Object, fila As Long, columna As Long
    Dim linea As String, texto As String
    Set flujo = CreateObject("ADODB.Stream")
    flujo.Type = 2
    flujo.Charset = "utf-8"
    flujo.Open
    For fila = 1 To ultimaFila
        linea = ""
        For columna = 1 To ultimaCol
            If columna > 1 Then linea = linea & separador
            texto = CStr(hoja.Cells(fila, columna).Value)
            texto = Replace(texto, Chr$(34), Chr$(34) & Chr$(34))
            linea = linea & Chr$(34) & texto & Chr$(34)
        Next columna
        flujo.WriteText linea & vbCrLf
    Next fila
    flujo.SaveToFile ruta, 2
    flujo.Close
    Set flujo = Nothing
End Sub

'===============================================================================

Private Function DetectarSeparadorCSV(ByVal ruta As String) As String
    Dim numeroArchivo As Integer, primeraLinea As String
    Dim i As Long, caracter As String, dentroDeComillas As Boolean
    Dim comas As Long, puntosYComa As Long

    numeroArchivo = FreeFile
    Open ruta For Input As #numeroArchivo
    Line Input #numeroArchivo, primeraLinea
    Close #numeroArchivo

    For i = 1 To Len(primeraLinea)
        caracter = Mid$(primeraLinea, i, 1)
        If caracter = """" Then
            dentroDeComillas = Not dentroDeComillas
        ElseIf Not dentroDeComillas Then
            If caracter = "," Then comas = comas + 1
            If caracter = ";" Then puntosYComa = puntosYComa + 1
        End If
    Next i

    If puntosYComa > comas Then
        DetectarSeparadorCSV = ";"
    Else
        DetectarSeparadorCSV = ","
    End If
End Function

'===============================================================================
' FUNCIÓN AUXILIAR: NombreArchivo
' OBJETIVO:
'   Extraer el nombre del archivo de una ruta completa para validar que el
'   usuario haya seleccionado jugadores.csv o partidas.csv.
'===============================================================================
Private Function NombreArchivo(ByVal ruta As String) As String
    NombreArchivo = Mid$(ruta, InStrRev(ruta, "\") + 1)
End Function

'===============================================================================
' FUNCIÓN: Verificar_Valores_Repetidos_en_tabla
' OBJETIVO:
'   Revisar todas las celdas de datos de BASE_de_JUGADORES y detectar valores
'   repetidos, ignorando celdas vacías y diferencias entre mayúsculas/minúsculas.
'
' RESULTADO:
'   Devuelve True si encuentra duplicados o si no encuentra la tabla. En esos
'   casos también muestra un mensaje con el detalle. Devuelve False si no hay
'   duplicados y la macro principal puede continuar.
'===============================================================================
Function Verificar_Valores_Repetidos_en_tabla() As Boolean
    Dim tbl As ListObject, hoja As Worksheet, celda As Range
    Dim vistos As Object, repetidos As Object, valor As String
    Dim clave As Variant, mensaje As String
    Verificar_Valores_Repetidos_en_tabla = False
    For Each hoja In ThisWorkbook.Worksheets
        Set tbl = Nothing
        On Error Resume Next
        Set tbl = hoja.ListObjects("BASE_de_JUGADORES")
        On Error GoTo 0
        If Not tbl Is Nothing Then Exit For
    Next hoja
    If tbl Is Nothing Then
        MsgBox "No se encontró la tabla BASE_de_JUGADORES.", vbCritical
        Verificar_Valores_Repetidos_en_tabla = True
        Exit Function
    End If
    Set vistos = CreateObject("Scripting.Dictionary")
    Set repetidos = CreateObject("Scripting.Dictionary")
    vistos.CompareMode = vbTextCompare
    repetidos.CompareMode = vbTextCompare
    If Not tbl.DataBodyRange Is Nothing Then
        For Each celda In tbl.DataBodyRange.Cells
            valor = Trim$(CStr(celda.Value))
            If valor <> "" Then
                If Not vistos.Exists(valor) Then
                    vistos.Add valor, celda.Address(False, False)
                ElseIf Not repetidos.Exists(valor) Then
                    repetidos.Add valor, vistos(valor) & " y " & celda.Address(False, False)
                Else
                    repetidos(valor) = repetidos(valor) & " y " & celda.Address(False, False)
                End If
            End If
        Next celda
    End If
    If repetidos.Count > 0 Then
        mensaje = "Se encontraron valores repetidos en BASE_de_JUGADORES:" & vbCrLf & vbCrLf
        For Each clave In repetidos.Keys
            mensaje = mensaje & "• " & clave & " en " & repetidos(clave) & vbCrLf
        Next clave
        MsgBox mensaje, vbExclamation, "Valores repetidos"
        Verificar_Valores_Repetidos_en_tabla = True
    End If
End Function


