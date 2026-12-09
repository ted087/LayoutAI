# LayoutAI

AI 智慧圖片翻譯與版面重建系統

## 公開操作版

開啟 [LayoutAI 線上版](https://ted087.github.io/LayoutAI/)，輸入你自己的 Gemini API Key 並上傳 JPG 或 PNG。也可改選「技術詞庫（免金鑰）」後載入範例。支援查看 OCR 座標、遮罩、背景修復、修改譯文及下載 PNG。

GitHub Pages 版使用 Tesseract.js 進行瀏覽器內 OCR，再用 Canvas 做遮罩修補與文字重繪。瀏覽器直接把 OCR 文字、區塊 ID 和版面座標送到 Google Gemini API。Gemini 逐區塊指定靠左、置中或靠右，Canvas 依原本的文字框重繪。在詞庫和手動模式中，改用本機的版面座標判斷。金鑰只在當前頁面使用，程式不會將它放入網址、證據紀錄或瀏覽器儲存空間。原圖與重建後的圖片由瀏覽器處理，無須啟動本機伺服器。第一次辨識某種語言時，需要下載該語言的 OCR 模型。

下面的 Windows 版保留 Python、Windows OCR／PaddleOCR、OpenCV 與 Pillow 的實作，供本機執行與比較。

公開版會讓相鄰、縮排相同且原圖字高接近的項目共用字級。繁中譯文會統一常見中文標點與空格。

## Windows 啟動

在專題資料夾開啟 PowerShell，使用 Python 3.10 以上。

```powershell
python -m pip install -r requirements.txt
python server.py
```

已安裝 Pillow、NumPy 和 OpenCV 時也可雙擊 start-layoutai.cmd。開啟 [本機 LayoutAI](http://127.0.0.1:8765/)，選「作業系統圖 PNG」或上傳 samples/os.png，按「開始辨識與翻譯」。可切換 OCR 座標、背景修復與遮罩。修改文字區塊後按「套用譯文」，再按「下載 PNG」。詞庫支援樣本及少量英翻繁中術語，其餘字串可手動補譯，留空會保留原文。

結束時在終端按 Ctrl+C。若 8765 已被使用，可執行 python server.py --port 8766，再開啟相應網址。此網址僅供運行程式的電腦使用。Windows OCR 需要安裝所選語言的 OCR 語言套件，英語使用 English (United States)。

## Gemini 翻譯

在 [Google AI Studio](https://aistudio.google.com/apikey) 建立自己的 API 金鑰，再於同一個 PowerShell 視窗設定金鑰並啟動。請勿將金鑰放進程式碼、影片、截圖或繳交資料。

```powershell
$env:GEMINI_API_KEY = [System.Net.NetworkCredential]::new("", (Read-Host "Gemini API key" -AsSecureString)).Password
python server.py
```

翻譯方式選「Gemini API」。預設使用 gemini-3.8-flash，也可在啟動前設定 GEMINI_MODEL，改用帳戶可使用且支援結構化輸出的模型。程式只傳 OCR 文字與 ID，圖片及座標留在本機。成功後展開「Gemini Prompt 與回傳結果」截圖。金鑰或連線有誤時，可直接在已辨識的區塊填入譯文，再按「套用譯文」。

## PaddleOCR

```powershell
python -m pip install -r requirements-paddle.txt
python server.py
```

介面選「PaddleOCR」。第一次啟動需連網下載模型，CPU 載入會較慢。已用 PaddleOCR 3.8.0、PaddlePaddle 3.3.1 與 PP-OCRv6 實測作業系統圖的 6 個標籤。在其他作業系統執行時可用 PaddleOCR，並以 LAYOUTAI_FONT 指定本機支援繁中的字型檔絕對路徑。

## 程式架構

| 檔案 | 主要工作 |
| --- | --- |
| server.py | Python 本機 HTTP API，檢查圖片、語言和座標 |
| pipeline.py | OCR、依 ID 驗證 Gemini 翻譯、OpenCV 修補和 Pillow 重繪 |
| windows_ocr.ps1 | 將 Windows OCR 辨識文字和單字框轉成 JSON |
| web/ | 上傳、比較、人工校正、PNG 下載與 Gemini 執行紀錄 |
| samples/ | Pillow 繪製的原創範例和產生程式 |

提案採前後端分離概念。本版的瀏覽器前端使用 HTML、CSS、JavaScript，後端使用 Python 標準庫 HTTP 伺服器。三個 API 分別處理辨識、翻譯與重建。

## 快速驗證

```powershell
python -m unittest discover -s tests -v
```

瀏覽器用兩張實圖測過 PNG 選檔、JPG 範例、下載、背景修復、兩種遮罩、重排與錯誤處理。PNG 的 6 個區塊全部重建；JPG 重建了 5 個英文標籤，另外 3 個圖示誤讀區塊留空保留。

字形遮罩會受低對比或紋理影響。旋轉文字目前以外接矩形水平排版，部分背景會留下細微修補痕跡。透明 PNG 以白色底合成，輸出 PNG 保持校正方向後的像素尺寸。

## 成果預覽

![原始圖與繁中譯圖](docs/layoutai-comparison.png)
