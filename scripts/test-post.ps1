param(
    [Parameter(Mandatory = $true)]
    [string]$Url
)

try {
    Write-Host "Posting to: $Url"

    $response = Invoke-WebRequest -Method Post -Uri $Url -ContentType 'application/json' -Body '{}' -ErrorAction Stop

    Write-Host "Status: $($response.StatusCode) $($response.StatusDescription)"
    if ($response.Content) {
        Write-Host "Response body:"
        Write-Host $response.Content
    } else {
        Write-Host "No response body returned."
    }
} catch {
    Write-Host "Request failed:" -ForegroundColor Red
    Write-Host $_.Exception.Message
    if ($_.Exception.Response -ne $null) {
        try {
            $errorResponse = $_.Exception.Response.GetResponseStream()
            if ($errorResponse) {
                $reader = New-Object System.IO.StreamReader($errorResponse)
                $body = $reader.ReadToEnd()
                if ($body) {
                    Write-Host "Response body:" -ForegroundColor Yellow
                    Write-Host $body
                }
            }
        } catch {
            # ignore failures reading the error body
        }
    }
}
