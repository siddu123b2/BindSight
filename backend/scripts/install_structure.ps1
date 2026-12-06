param([string]$StructureHome = (Join-Path $env:LOCALAPPDATA 'cpi-fold-gpu'))
$ErrorActionPreference = 'Stop'
$bin = Join-Path $StructureHome 'Scripts'
$python = Join-Path $bin 'python.exe'
New-Item -ItemType Directory -Force $bin | Out-Null
if (!(Test-Path -LiteralPath $python)) {
    Expand-Archive -LiteralPath (Join-Path $PSScriptRoot '.runtime\python.zip') -DestinationPath $bin
}
Set-Content -LiteralPath (Join-Path $bin 'python312._pth') -Encoding ASCII -Value @('python312.zip','.','Lib\site-packages','import site')
& $python -m pip --version
if ($LASTEXITCODE) { & $python (Join-Path $PSScriptRoot '.runtime\get-pip.py') }
if ($LASTEXITCODE) { throw 'pip bootstrap failed.' }
& $python -m pip install 'torch==2.15.0+cu132' --index-url https://download.pytorch.org/whl/cu132
if ($LASTEXITCODE) { throw 'CUDA PyTorch download/install failed. Rerun this script to retry.' }
& $python -m pip install 'transformers==4.57.3' 'accelerate==1.10.1' biopython scipy hf_xet
if ($LASTEXITCODE) { throw 'ESMFold dependencies failed.' }
$archive = Join-Path $StructureHome 'p2rank_2.5.1.tar.gz'
if (!(Test-Path (Join-Path $StructureHome 'p2rank_2.5.1\bin\p2rank.jar'))) {
    curl.exe -sS -L --fail --retry 3 --continue-at - -o $archive 'https://github.com/rdk/p2rank/releases/download/2.5.1/p2rank_2.5.1.tar.gz'
    if ($LASTEXITCODE) { throw 'P2Rank download incomplete. Rerun to resume.' }
    tar.exe -xzf $archive -C $StructureHome
    if ($LASTEXITCODE) { throw 'P2Rank extraction failed.' }
}
$env:HF_HOME = Join-Path $StructureHome 'huggingface'
$env:HF_HUB_DISABLE_TELEMETRY = '1'
& $python -c "import os; from huggingface_hub import snapshot_download; snapshot_download('facebook/esmfold_v1', cache_dir=os.path.join(os.environ['HF_HOME'],'hub'), allow_patterns=['config.json','pytorch_model.bin','vocab.txt','tokenizer_config.json','special_tokens_map.json'])"
if ($LASTEXITCODE) { throw 'Model download incomplete. Rerun this script to resume.' }
& $python -c "import torch; from transformers import EsmForProteinFolding; assert torch.cuda.is_available(), 'CUDA unavailable: check the NVIDIA driver'; print(torch.__version__, torch.cuda.get_device_name(0))"
if ($LASTEXITCODE) { throw 'Folding runtime verification failed.' }
java -Xmx2048m -cp "$StructureHome\p2rank_2.5.1\bin\p2rank.jar;$StructureHome\p2rank_2.5.1\bin\lib\*" cz.siret.prank.program.Main -v
if ($LASTEXITCODE) { throw 'P2Rank verification failed; Java 17-24 is required.' }
Write-Output 'Folding dependencies and weights installed. A real folding job must still pass before claiming end-to-end support.'
