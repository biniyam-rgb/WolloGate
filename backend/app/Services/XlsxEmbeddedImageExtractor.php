<?php

namespace App\Services;

use DOMDocument;
use DOMElement;
use DOMXPath;
use ZipArchive;

class XlsxEmbeddedImageExtractor
{
    private const MAX_IMAGE_BYTES = 2097152; // 2 MB

    private const ALLOWED_MIME_EXT = [
        'image/jpeg' => 'jpg',
        'image/png' => 'png',
        'image/webp' => 'webp',
        'image/gif' => 'gif',
    ];

    /**
     * Extract embedded images from the first worksheet of an .xlsx file, indexed by [1-based row][0-based col].
     *
     * Supports both classic OOXML worksheet drawings (twoCellAnchor / oneCellAnchor)
     * and Excel 365 "Place in Cell" richData images (vm attribute).
     *
     * @return array<int, array<int, array{bytes: string, ext: string, mime: string}>>
     */
    public function extractPrimarySheetImages(string $absolutePath): array
    {
        if (! is_file($absolutePath) || ! class_exists(ZipArchive::class)) {
            return [];
        }

        $zip = new ZipArchive();
        if ($zip->open($absolutePath) !== true) {
            return [];
        }

        try {
            $sheetPath = $this->resolvePrimaryWorksheetPath($zip);
            $images = $this->extractDrawingImages($zip, $sheetPath);
            $richDataImages = $this->extractRichDataCellImages($zip, $sheetPath);

            foreach ($richDataImages as $row => $cols) {
                foreach ($cols as $col => $imageData) {
                    if (! isset($images[$row][$col])) {
                        $images[$row][$col] = $imageData;
                    }
                }
            }

            return $images;
        } finally {
            $zip->close();
        }
    }

    /**
     * @return array<int, array<int, array{bytes: string, ext: string, mime: string}>>
     */
    private function extractDrawingImages(ZipArchive $zip, string $sheetPath): array
    {
        $sheetRels = $this->readRelationships($zip, $this->relsPathFor($sheetPath));
        $images = [];

        foreach ($sheetRels as $rel) {
            if (! str_ends_with($rel['type'], '/drawing')) {
                continue;
            }

            $drawingPath = $this->resolveZipPath($this->dirnameInZip($sheetPath), $rel['target']);
            $drawingXml = $zip->getFromName($drawingPath);
            if (! is_string($drawingXml) || $drawingXml === '') {
                continue;
            }

            $drawingRels = $this->readRelationships($zip, $this->relsPathFor($drawingPath));
            $dom = $this->loadXml($drawingXml);
            if (! $dom) {
                continue;
            }

            $xpath = new DOMXPath($dom);
            $xpath->registerNamespace('xdr', 'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing');
            $xpath->registerNamespace('a', 'http://schemas.openxmlformats.org/drawingml/2006/main');
            $xpath->registerNamespace('r', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships');

            $anchors = $xpath->query('//*[local-name()="twoCellAnchor" or local-name()="oneCellAnchor"]');
            if (! $anchors) {
                continue;
            }

            foreach ($anchors as $anchor) {
                if (! $anchor instanceof DOMElement) {
                    continue;
                }

                $colNode = $xpath->query('.//*[local-name()="from"]/*[local-name()="col"]', $anchor)?->item(0);
                $rowNode = $xpath->query('.//*[local-name()="from"]/*[local-name()="row"]', $anchor)?->item(0);
                $blipNode = $xpath->query('.//*[local-name()="blip"]', $anchor)?->item(0);

                if (! $colNode || ! $rowNode || ! $blipNode instanceof DOMElement) {
                    continue;
                }

                $colZero = (int) trim($colNode->textContent);
                $rowOneBased = ((int) trim($rowNode->textContent)) + 1;
                $embedId = $blipNode->getAttributeNS(
                    'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
                    'embed'
                ) ?: $blipNode->getAttribute('r:embed');

                if ($embedId === '' || ! isset($drawingRels[$embedId])) {
                    continue;
                }

                $mediaPath = $this->resolveZipPath(
                    $this->dirnameInZip($drawingPath),
                    $drawingRels[$embedId]['target']
                );
                $validated = $this->readValidatedImage($zip, $mediaPath);
                if ($validated !== null && ! isset($images[$rowOneBased][$colZero])) {
                    $images[$rowOneBased][$colZero] = $validated;
                }
            }
        }

        return $images;
    }

    /**
     * Handle Microsoft Excel 365 "Place in Cell" images linked via cell vm="..." -> richData.
     *
     * @return array<int, array<int, array{bytes: string, ext: string, mime: string}>>
     */
    private function extractRichDataCellImages(ZipArchive $zip, string $sheetPath): array
    {
        $richValXml = $zip->getFromName('xl/richData/rdrichvalue.xml');
        $richRelXml = $zip->getFromName('xl/richData/richValueRel.xml');
        $sheetXml = $zip->getFromName($sheetPath);

        if (! is_string($richValXml) || ! is_string($richRelXml) || ! is_string($sheetXml)) {
            return [];
        }

        $richRels = $this->readRelationships($zip, 'xl/richData/_rels/richValueRel.xml.rels');
        if (empty($richRels)) {
            return [];
        }

        $relDom = $this->loadXml($richRelXml);
        $valDom = $this->loadXml($richValXml);
        $sheetDom = $this->loadXml($sheetXml);
        if (! $relDom || ! $valDom || ! $sheetDom) {
            return [];
        }

        // Map 0-based richValueRel index -> rId
        $relIndexToRid = [];
        $relXpath = new DOMXPath($relDom);
        $rels = $relXpath->query('//*[local-name()="rel"]');
        if ($rels) {
            $idx = 0;
            foreach ($rels as $relNode) {
                if ($relNode instanceof DOMElement) {
                    $rid = $relNode->getAttributeNS(
                        'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
                        'id'
                    ) ?: $relNode->getAttribute('r:id');
                    $relIndexToRid[$idx] = $rid;
                    $idx++;
                }
            }
        }

        // Map 1-based vm index -> 0-based richValueRel index (first <v> inside <rv>)
        $vmToRid = [];
        $valXpath = new DOMXPath($valDom);
        $rvs = $valXpath->query('//*[local-name()="rv"]');
        if ($rvs) {
            $vmIdx = 1;
            foreach ($rvs as $rvNode) {
                if ($rvNode instanceof DOMElement) {
                    $vNode = $valXpath->query('./*[local-name()="v"]', $rvNode)?->item(0);
                    if ($vNode) {
                        $relIdx = (int) trim($vNode->textContent);
                        if (isset($relIndexToRid[$relIdx])) {
                            $vmToRid[$vmIdx] = $relIndexToRid[$relIdx];
                        }
                    }
                    $vmIdx++;
                }
            }
        }

        $images = [];
        $sheetXpath = new DOMXPath($sheetDom);
        $cells = $sheetXpath->query('//*[local-name()="c"][@vm]');
        if ($cells) {
            foreach ($cells as $cell) {
                if (! $cell instanceof DOMElement) {
                    continue;
                }
                $ref = $cell->getAttribute('r');
                $vm = (int) $cell->getAttribute('vm');
                if ($ref === '' || ! isset($vmToRid[$vm])) {
                    continue;
                }
                $rid = $vmToRid[$vm];
                if (! isset($richRels[$rid])) {
                    continue;
                }
                $coords = $this->parseCellReference($ref);
                if ($coords === null) {
                    continue;
                }
                $mediaPath = $this->resolveZipPath('xl/richData', $richRels[$rid]['target']);
                $validated = $this->readValidatedImage($zip, $mediaPath);
                if ($validated !== null) {
                    $images[$coords['row']][$coords['col']] = $validated;
                }
            }
        }

        return $images;
    }

    private function resolvePrimaryWorksheetPath(ZipArchive $zip): string
    {
        $workbookXml = $zip->getFromName('xl/workbook.xml');
        if (! is_string($workbookXml)) {
            return 'xl/worksheets/sheet1.xml';
        }

        $dom = $this->loadXml($workbookXml);
        if (! $dom) {
            return 'xl/worksheets/sheet1.xml';
        }

        $xpath = new DOMXPath($dom);
        $firstSheet = $xpath->query('//*[local-name()="sheet"]')?->item(0);
        if (! $firstSheet instanceof DOMElement) {
            return 'xl/worksheets/sheet1.xml';
        }

        $rid = $firstSheet->getAttributeNS(
            'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
            'id'
        ) ?: $firstSheet->getAttribute('r:id');

        $workbookRels = $this->readRelationships($zip, 'xl/_rels/workbook.xml.rels');
        if ($rid !== '' && isset($workbookRels[$rid])) {
            return $this->resolveZipPath('xl', $workbookRels[$rid]['target']);
        }

        return 'xl/worksheets/sheet1.xml';
    }

    /**
     * @return array<string, array{type: string, target: string}>
     */
    private function readRelationships(ZipArchive $zip, string $relsPath): array
    {
        $xml = $zip->getFromName($relsPath);
        if (! is_string($xml) || $xml === '') {
            return [];
        }

        $dom = $this->loadXml($xml);
        if (! $dom) {
            return [];
        }

        $map = [];
        $xpath = new DOMXPath($dom);
        $nodes = $xpath->query('//*[local-name()="Relationship"]');
        if ($nodes) {
            foreach ($nodes as $node) {
                if (! $node instanceof DOMElement) {
                    continue;
                }
                $id = $node->getAttribute('Id');
                $type = $node->getAttribute('Type');
                $target = $node->getAttribute('Target');
                if ($id !== '' && $target !== '') {
                    $map[$id] = ['type' => $type, 'target' => $target];
                }
            }
        }

        return $map;
    }

    /**
     * @return array{bytes: string, ext: string, mime: string}|null
     */
    private function readValidatedImage(ZipArchive $zip, string $mediaPath): ?array
    {
        $bytes = $zip->getFromName($mediaPath);
        if (! is_string($bytes) || $bytes === '' || strlen($bytes) > self::MAX_IMAGE_BYTES) {
            return null;
        }

        $info = @getimagesizefromstring($bytes);
        if (! is_array($info) || empty($info['mime'])) {
            return null;
        }

        $mime = strtolower((string) $info['mime']);
        if (! isset(self::ALLOWED_MIME_EXT[$mime])) {
            return null;
        }

        return [
            'bytes' => $bytes,
            'ext' => self::ALLOWED_MIME_EXT[$mime],
            'mime' => $mime,
        ];
    }

    private function loadXml(string $xml): ?DOMDocument
    {
        $dom = new DOMDocument();
        $prev = libxml_use_internal_errors(true);
        $ok = $dom->loadXML($xml, LIBXML_NONET | LIBXML_NOBLANKS);
        libxml_clear_errors();
        libxml_use_internal_errors($prev);

        return $ok ? $dom : null;
    }

    private function relsPathFor(string $partPath): string
    {
        $dir = $this->dirnameInZip($partPath);
        $base = basename($partPath);

        return ($dir === '' ? '' : $dir.'/') . '_rels/' . $base . '.rels';
    }

    private function dirnameInZip(string $path): string
    {
        $pos = strrpos($path, '/');

        return $pos === false ? '' : substr($path, 0, $pos);
    }

    private function resolveZipPath(string $baseDir, string $target): string
    {
        $normalizedTarget = str_replace('\\', '/', $target);
        if (str_starts_with($normalizedTarget, '/')) {
            $combined = ltrim($normalizedTarget, '/');
        } else {
            $combined = ($baseDir === '' ? '' : $baseDir.'/') . $normalizedTarget;
        }

        $parts = explode('/', $combined);
        $resolved = [];
        foreach ($parts as $part) {
            if ($part === '' || $part === '.') {
                continue;
            }
            if ($part === '..') {
                array_pop($resolved);
            } else {
                $resolved[] = $part;
            }
        }

        return implode('/', $resolved);
    }

    /**
     * @return array{row: int, col: int}|null
     */
    private function parseCellReference(string $ref): ?array
    {
        if (! preg_match('/^\$?([A-Z]+)\$?([0-9]+)$/i', $ref, $m)) {
            return null;
        }

        $letters = strtoupper($m[1]);
        $col = 0;
        $len = strlen($letters);
        for ($i = 0; $i < $len; $i++) {
            $col = ($col * 26) + (ord($letters[$i]) - ord('A') + 1);
        }

        return [
            'row' => (int) $m[2],
            'col' => $col - 1,
        ];
    }
}
