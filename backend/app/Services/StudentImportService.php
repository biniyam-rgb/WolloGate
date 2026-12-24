<?php

namespace App\Services;

use App\Models\AcademicStatus;
use App\Models\DataImport;
use App\Models\DataReconciliationLog;
use App\Models\Student;
use App\Models\StudentStatusHistory;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use OpenSpout\Common\Entity\Row;
use OpenSpout\Reader\CSV\Reader as CsvReader;
use OpenSpout\Reader\ODS\Reader as OdsReader;
use OpenSpout\Reader\ReaderInterface;
use OpenSpout\Reader\XLSX\Reader as XlsxReader;
use OpenSpout\Writer\XLSX\Writer as XlsxWriter;
use Throwable;

class StudentImportService
{
    public function __construct(
        private readonly XlsxEmbeddedImageExtractor $imageExtractor,
        private readonly StudentDeletionService $deletionService,
    ) {}

    private const HEADER_ALIASES = [
        'student_id' => 'student_number',
        'student_number' => 'student_number',
        'university_id' => 'student_number',
        'id_number' => 'student_number',
        'full_name' => 'full_name',
        'name' => 'full_name',
        'student_name' => 'full_name',
        'email' => 'email',
        'email_address' => 'email',
        'phone' => 'phone',
        'phone_number' => 'phone',
        'department' => 'department',
        'faculty_college' => 'faculty_college',
        'college' => 'faculty_college',
        'faculty' => 'faculty_college',
        'program' => 'program',
        'year_batch' => 'year_batch',
        'academic_year' => 'year_batch',
        'year' => 'year_batch',
        'batch' => 'year_batch',
        'academic_status' => 'academic_status',
        'status' => 'academic_status',
        'photo_reference' => 'photo_reference',
        'photo' => 'photo_reference',
        'student_photo' => 'photo_reference',
        'picture' => 'photo_reference',
        'photo_image' => 'photo_reference',
        'barcode_value' => 'barcode_value',
        'bar_code_value' => 'barcode_value',
        'barcode_text' => 'barcode_value',
        'qr_value' => 'barcode_value',
        'card_id' => 'barcode_value',
        'barcode' => 'barcode_column',
        'bar_code' => 'barcode_column',
        'qr_code' => 'barcode_column',
    ];

    private const REQUIRED_FIELDS = [
        'student_number',
        'full_name',
        'academic_status',
    ];

    public static function progressCacheKey(string $progressKey): string
    {
        return "student_import_progress:{$progressKey}";
    }

    public function preview(UploadedFile $file, User $uploader, Request $request, ?string $progressKey = null): array
    {
        $this->reportProgress($progressKey, 'reading', 0, 0, 'Reading spreadsheet…', 'running', 5);

        $extension = strtolower($file->getClientOriginalExtension() ?: $file->extension() ?: '');
        $storedPath = Storage::disk('local')->putFileAs(
            'imports/students',
            $file,
            uniqid('import_', true).'.'.$extension
        );

        $absolutePath = Storage::disk('local')->path($storedPath);

        $dataImport = DataImport::create([
            'import_type' => 'students',
            'file_name' => $file->getClientOriginalName(),
            'file_path' => $storedPath,
            'uploaded_by' => $uploader->id,
            'status' => 'pending',
            'started_at' => now(),
        ]);

        try {
            $parsed = $this->parseSpreadsheet($absolutePath, $extension, $progressKey, 'validating');
        } catch (Throwable $e) {
            $this->reportProgress($progressKey, 'failed', 0, 0, $e->getMessage(), 'failed', 100);
            $errors = [['row' => 1, 'student_number' => null, 'error' => $e->getMessage()]];
            $dataImport->forceFill([
                'status' => 'failed',
                'error_count' => 1,
                'errors_summary' => $errors,
                'completed_at' => now(),
            ])->save();

            return [
                'import' => $dataImport->fresh(),
                'missing_columns' => [],
                'preview_rows' => [],
                'errors' => $errors,
                'summary' => [
                    'total_rows' => 0,
                    'valid_rows' => 0,
                    'new_count' => 0,
                    'update_count' => 0,
                    'reconcile_count' => 0,
                    'error_count' => 1,
                ],
            ];
        }

        if (! empty($parsed['missing_columns'])) {
            $missingMsg = 'Missing required columns: '.implode(', ', $parsed['missing_columns']);
            $this->reportProgress($progressKey, 'failed', 0, $parsed['total_rows'], $missingMsg, 'failed', 100);
            $errors = [[
                'row' => 1,
                'student_number' => null,
                'error' => $missingMsg,
            ]];

            $dataImport->forceFill([
                'status' => 'failed',
                'total_rows' => $parsed['total_rows'],
                'error_count' => 1,
                'errors_summary' => $errors,
                'completed_at' => now(),
            ])->save();

            return [
                'import' => $dataImport->fresh(),
                'missing_columns' => $parsed['missing_columns'],
                'preview_rows' => [],
                'errors' => $errors,
                'summary' => [
                    'total_rows' => $parsed['total_rows'],
                    'valid_rows' => 0,
                    'new_count' => 0,
                    'update_count' => 0,
                    'reconcile_count' => 0,
                    'error_count' => 1,
                ],
            ];
        }

        $dataImport->forceFill([
            'status' => 'validated',
            'total_rows' => $parsed['total_rows'],
            'error_count' => count($parsed['errors']),
            'errors_summary' => $parsed['errors'],
        ])->save();

        $this->stagePreviewPhotos($dataImport, $parsed['valid_rows'], $progressKey);

        $totalRows = $parsed['total_rows'];
        $errorCount = count($parsed['errors']);
        $doneMessage = sprintf(
            'Validated %s of %s rows%s',
            number_format($totalRows),
            number_format($totalRows),
            $errorCount > 0 ? " ({$errorCount} error".($errorCount === 1 ? '' : 's').')' : ''
        );
        $this->reportProgress($progressKey, 'validated', $totalRows, $totalRows, $doneMessage, 'completed', 100);

        $previewRows = array_map(
            function (array $row) use ($dataImport): array {
                $previewUrl = $row['has_photo']
                    ? "/api/imports/students/{$dataImport->id}/preview-photo/{$row['row']}"
                    : null;

                return [
                    'row' => $row['row'],
                    'action' => $row['action'],
                    'student_number' => $row['student_number'],
                    'full_name' => $row['full_name'],
                    'email' => $row['email'],
                    'phone' => $row['phone'],
                    'department' => $row['department'],
                    'faculty_college' => $row['faculty_college'],
                    'program' => $row['program'],
                    'year_batch' => $row['year_batch'],
                    'academic_status_id' => $row['academic_status_id'],
                    'academic_status' => $row['academic_status'],
                    'academic_status_name' => $row['academic_status_name'],
                    'barcode_value' => $row['barcode_value'],
                    'has_barcode_image' => $row['has_barcode_image'],
                    'photo_reference' => $row['photo_reference'],
                    'has_photo' => $row['has_photo'],
                    'photo_source' => $row['photo_source'],
                    'preview_photo_url' => $previewUrl,
                ];
            },
            array_slice($parsed['valid_rows'], 0, 100)
        );

        AuditLogger::log(
            action: 'import.students_previewed',
            request: $request,
            userId: $uploader->id,
            auditable: $dataImport,
            newValues: $parsed['summary'],
        );

        return [
            'import' => $dataImport->fresh(),
            'missing_columns' => [],
            'preview_rows' => $previewRows,
            'errors' => $parsed['errors'],
            'summary' => $parsed['summary'],
        ];
    }

    public function confirm(DataImport $dataImport, User $actor, Request $request, ?string $progressKey = null): array
    {
        if ($dataImport->status !== 'validated') {
            $msg = 'Only validated pending imports can be confirmed.';
            $this->reportProgress($progressKey, 'failed', 0, 0, $msg, 'failed', 100);
            throw new \RuntimeException($msg);
        }

        if (! $dataImport->file_path || ! Storage::disk('local')->exists($dataImport->file_path)) {
            $msg = 'Import file is no longer available on server storage.';
            $this->reportProgress($progressKey, 'failed', 0, 0, $msg, 'failed', 100);
            throw new \RuntimeException($msg);
        }

        $this->reportProgress($progressKey, 'preparing', 0, 0, 'Preparing rows for import…', 'running', 5);

        $extension = strtolower(pathinfo($dataImport->file_path, PATHINFO_EXTENSION));
        $absolutePath = Storage::disk('local')->path($dataImport->file_path);
        $parsed = $this->parseSpreadsheet($absolutePath, $extension, $progressKey, 'preparing');

        if (! empty($parsed['missing_columns'])) {
            $msg = 'Missing required columns: '.implode(', ', $parsed['missing_columns']);
            $this->reportProgress($progressKey, 'failed', 0, 0, $msg, 'failed', 100);
            throw new \RuntimeException($msg);
        }

        $validTotal = count($parsed['valid_rows']);
        $createdCount = 0;
        $updatedCount = 0;
        $reconciledCount = 0;
        $photosImportedCount = 0;
        $skippedCount = count($parsed['errors']);

        DB::transaction(function () use (
            $parsed,
            $dataImport,
            $actor,
            $request,
            $progressKey,
            $validTotal,
            $skippedCount,
            &$createdCount,
            &$updatedCount,
            &$reconciledCount,
            &$photosImportedCount,
        ): void {
            $processed = 0;
            foreach ($parsed['valid_rows'] as $row) {
                $processed++;
                if ($this->shouldReportProgress($processed, $validTotal)) {
                    $pct = $validTotal > 0 ? 25 + (int) round(($processed / $validTotal) * 70) : 95;
                    $this->reportProgress(
                        $progressKey,
                        'importing',
                        $processed,
                        $validTotal,
                        sprintf('Importing… %s of %s rows', number_format($processed), number_format($validTotal)),
                        'running',
                        $pct
                    );
                }

                $existing = Student::where('student_number', $row['student_number'])->first();
                $resolvedPhotoPath = $this->persistStudentPhotoForCommit($row, $dataImport, $existing?->photo_path);
                if ($resolvedPhotoPath !== null && $resolvedPhotoPath !== $existing?->photo_path) {
                    $photosImportedCount++;
                }

                if (! $existing) {
                    $student = Student::create([
                        'student_number' => $row['student_number'],
                        'full_name' => $row['full_name'],
                        'email' => $row['email'],
                        'phone' => $row['phone'],
                        'department' => $row['department'],
                        'faculty_college' => $row['faculty_college'],
                        'program' => $row['program'],
                        'year_batch' => $row['year_batch'],
                        'academic_status_id' => $row['academic_status_id'],
                        'academic_status' => $row['academic_status'],
                        'photo_path' => $resolvedPhotoPath,
                        'is_temporary' => false,
                        'data_source' => 'excel_import',
                        'last_synced_at' => now(),
                        'created_by' => $actor->id,
                        'updated_by' => $actor->id,
                    ]);

                    StudentStatusHistory::create([
                        'student_id' => $student->id,
                        'previous_status' => null,
                        'new_status' => $row['academic_status'],
                        'changed_by' => $actor->id,
                        'data_import_id' => $dataImport->id,
                        'reason' => 'Initial official student import',
                        'changed_at' => now(),
                    ]);

                    $createdCount++;

                    continue;
                }

                $wasTemporary = (bool) $existing->is_temporary;
                $previousStatus = $existing->academic_status;

                $existing->fill([
                    'full_name' => $row['full_name'],
                    'email' => $row['email'] ?? $existing->email,
                    'phone' => $row['phone'] ?? $existing->phone,
                    'department' => $row['department'] ?? $existing->department,
                    'faculty_college' => $row['faculty_college'] ?? $existing->faculty_college,
                    'program' => $row['program'] ?? $existing->program,
                    'year_batch' => $row['year_batch'] ?? $existing->year_batch,
                    'academic_status_id' => $row['academic_status_id'],
                    'academic_status' => $row['academic_status'],
                    'photo_path' => $resolvedPhotoPath ?? $existing->photo_path,
                    'is_temporary' => false,
                    'data_source' => 'excel_import',
                    'last_synced_at' => now(),
                    'reconciled_at' => $wasTemporary ? now() : $existing->reconciled_at,
                    'updated_by' => $actor->id,
                ])->save();

                if ($previousStatus !== $row['academic_status']) {
                    StudentStatusHistory::create([
                        'student_id' => $existing->id,
                        'previous_status' => $previousStatus,
                        'new_status' => $row['academic_status'],
                        'changed_by' => $actor->id,
                        'data_import_id' => $dataImport->id,
                        'reason' => $wasTemporary
                            ? 'Temporary record reconciled by official import'
                            : 'Academic status updated by official import',
                        'changed_at' => now(),
                    ]);
                }

                if ($wasTemporary) {
                    DataReconciliationLog::create([
                        'data_import_id' => $dataImport->id,
                        'record_type' => 'student',
                        'temporary_student_id' => $existing->id,
                        'official_student_id' => $existing->id,
                        'match_identifier' => $existing->student_number,
                        'match_status' => 'matched_auto',
                        'reviewed_by' => $actor->id,
                        'reviewed_at' => now(),
                        'notes' => 'Automatically reconciled temporary student record by exact university ID; linked computers and history preserved.',
                    ]);

                    $reconciledCount++;
                }

                $updatedCount++;
            }

            $errorCount = count($parsed['errors']);
            $dataImport->forceFill([
                'status' => $errorCount > 0 ? 'completed_with_errors' : 'completed',
                'total_rows' => $parsed['total_rows'],
                'created_count' => $createdCount,
                'updated_count' => $updatedCount,
                'skipped_count' => $skippedCount,
                'error_count' => $errorCount,
                'errors_summary' => $parsed['errors'],
                'completed_at' => now(),
            ])->save();

            AuditLogger::log(
                action: 'import.students_completed',
                request: $request,
                userId: $actor->id,
                auditable: $dataImport,
                newValues: [
                    'created_count' => $createdCount,
                    'updated_count' => $updatedCount,
                    'reconciled_count' => $reconciledCount,
                    'photos_imported_count' => $photosImportedCount,
                    'error_count' => $errorCount,
                ],
            );
        });

        Storage::disk('local')->deleteDirectory("imports/previews/{$dataImport->id}");

        $this->reportProgress(
            $progressKey,
            'completed',
            $validTotal,
            $validTotal,
            sprintf('Imported %s of %s rows', number_format($validTotal), number_format($validTotal)),
            'completed',
            100
        );

        return [
            'import' => $dataImport->fresh(),
            'reconciled_count' => $reconciledCount,
            'photos_imported_count' => $photosImportedCount,
        ];
    }

    public function generateSampleTemplateFile(): string
    {
        $tempPath = storage_path('app/private/imports/student_import_template.xlsx');
        if (! is_dir(dirname($tempPath))) {
            mkdir(dirname($tempPath), 0775, true);
        }

        $writer = new XlsxWriter();
        $writer->openToFile($tempPath);
        $writer->addRow(Row::fromValues([
            'student_id',
            'full_name',
            'email',
            'phone',
            'department',
            'college',
            'program',
            'academic_year',
            'academic_status',
            'photo_reference',
        ]));
        $writer->addRow(Row::fromValues([
            'WU/1001/16',
            'Abebe Kebede',
            'abebe.kebede@wollo.edu.et',
            '0911000000',
            'Computer Science',
            'Informatics',
            'BSc',
            '3rd Year',
            'Active',
            '',
        ]));
        $writer->close();

        return $tempPath;
    }

    private function parseSpreadsheet(
        string $absolutePath,
        string $extension,
        ?string $progressKey = null,
        string $phase = 'validating',
    ): array {
        $embeddedImages = $extension === 'xlsx'
            ? $this->imageExtractor->extractPrimarySheetImages($absolutePath)
            : [];

        $expectedTotalRows = $progressKey !== null
            ? $this->countSpreadsheetDataRows($absolutePath, $extension, $embeddedImages)
            : 0;

        $reader = $this->createReader($extension);
        $reader->open($absolutePath);

        $statuses = AcademicStatus::query()->where('is_active', true)->get();
        $statusMap = [];
        foreach ($statuses as $status) {
            $statusMap[strtolower(trim($status->code))] = $status;
            $statusMap[strtolower(trim($status->name))] = $status;
        }

        $existingStudents = Student::query()
            ->get(['id', 'student_number', 'is_temporary'])
            ->keyBy(fn (Student $s) => strtoupper(trim($s->student_number)));

        $headerMap = null;
        $photoColumnIndices = [];
        $barcodeColumnIndices = [];
        $missingColumns = [];
        $validRows = [];
        $errors = [];
        $seenStudentNumbers = [];
        $totalDataRows = 0;
        $newCount = 0;
        $updateCount = 0;
        $reconcileCount = 0;

        try {
            foreach ($reader->getSheetIterator() as $sheet) {
                $rowIndex = 0;
                foreach ($sheet->getRowIterator() as $row) {
                    $rowIndex++;
                    $cells = array_map(
                        fn ($cell) => $this->normalizeCellValue($cell->getValue()),
                        $row->getCells(),
                    );

                    // Skip blank rows before or between data, unless embedded images exist on the row.
                    if ($this->isEmptyRow($cells) && empty($embeddedImages[$rowIndex])) {
                        continue;
                    }

                    if ($headerMap === null) {
                        $headerMap = $this->mapHeaders($cells);
                        foreach ($headerMap as $colIdx => $fieldName) {
                            if ($fieldName === 'photo_reference') {
                                $photoColumnIndices[] = $colIdx;
                            } elseif ($fieldName === 'barcode_column') {
                                $barcodeColumnIndices[] = $colIdx;
                            }
                        }

                        foreach (self::REQUIRED_FIELDS as $requiredField) {
                            if (! in_array($requiredField, $headerMap, true)) {
                                $missingColumns[] = $requiredField === 'student_number'
                                    ? 'student_id'
                                    : $requiredField;
                            }
                        }

                        if (! empty($missingColumns)) {
                            return [
                                'missing_columns' => $missingColumns,
                                'total_rows' => 0,
                                'valid_rows' => [],
                                'errors' => [],
                                'summary' => [],
                            ];
                        }

                        continue;
                    }

                    $totalDataRows++;
                    if ($progressKey !== null && $expectedTotalRows > 0 && $this->shouldReportProgress($totalDataRows, $expectedTotalRows)) {
                        $labelPrefix = $phase === 'preparing' ? 'Preparing…' : 'Validating…';
                        $pct = $phase === 'preparing'
                            ? 5 + (int) round(($totalDataRows / $expectedTotalRows) * 20)
                            : 10 + (int) round(($totalDataRows / $expectedTotalRows) * 70);
                        $this->reportProgress(
                            $progressKey,
                            $phase,
                            $totalDataRows,
                            $expectedTotalRows,
                            sprintf(
                                '%s %s of %s rows',
                                $labelPrefix,
                                number_format($totalDataRows),
                                number_format($expectedTotalRows)
                            ),
                            'running',
                            $pct
                        );
                    }
                    $assoc = $this->extractRowFields($cells, $headerMap);
                    $studentNumber = trim((string) ($assoc['student_number'] ?? ''));
                    $fullName = trim((string) ($assoc['full_name'] ?? ''));
                    $rawStatus = trim((string) ($assoc['academic_status'] ?? ''));
                    $email = trim((string) ($assoc['email'] ?? ''));
                    $barcodeValue = trim((string) ($assoc['barcode_value'] ?? ''));

                    if ($studentNumber === '') {
                        $errors[] = [
                            'row' => $rowIndex,
                            'student_number' => null,
                            'error' => 'Missing student_id / student_number.',
                        ];

                        continue;
                    }

                    if ($barcodeValue !== '' && strcasecmp($studentNumber, $barcodeValue) !== 0) {
                        $errors[] = [
                            'row' => $rowIndex,
                            'student_number' => $studentNumber,
                            'error' => "Barcode Value '{$barcodeValue}' does not match Student ID '{$studentNumber}'.",
                        ];

                        continue;
                    }

                    $normalizedKey = strtoupper($studentNumber);
                    if (isset($seenStudentNumbers[$normalizedKey])) {
                        $errors[] = [
                            'row' => $rowIndex,
                            'student_number' => $studentNumber,
                            'error' => "Duplicate student_id in import file (first seen at row {$seenStudentNumbers[$normalizedKey]}).",
                        ];

                        continue;
                    }
                    $seenStudentNumbers[$normalizedKey] = $rowIndex;

                    if ($fullName === '') {
                        $errors[] = [
                            'row' => $rowIndex,
                            'student_number' => $studentNumber,
                            'error' => 'Missing full_name.',
                        ];

                        continue;
                    }

                    if ($email !== '' && ! filter_var($email, FILTER_VALIDATE_EMAIL)) {
                        $errors[] = [
                            'row' => $rowIndex,
                            'student_number' => $studentNumber,
                            'error' => "Invalid email address '{$email}'.",
                        ];

                        continue;
                    }

                    $statusKey = strtolower(str_replace(' ', '_', $rawStatus));
                    $statusDef = $statusMap[strtolower($rawStatus)] ?? $statusMap[$statusKey] ?? null;

                    if (! $statusDef) {
                        $errors[] = [
                            'row' => $rowIndex,
                            'student_number' => $studentNumber,
                            'error' => "Unrecognized academic_status '{$rawStatus}'.",
                        ];

                        continue;
                    }

                    $existing = $existingStudents->get($normalizedKey);
                    $actionType = 'new';
                    if ($existing) {
                        if ($existing->is_temporary) {
                            $actionType = 'reconcile_temporary';
                            $reconcileCount++;
                        } else {
                            $actionType = 'update';
                            $updateCount++;
                        }
                    } else {
                        $newCount++;
                    }

                    $photoRef = $this->nullableString($assoc['photo_reference'] ?? null);
                    $embeddedPhoto = $this->findRowImageForColumns($embeddedImages[$rowIndex] ?? [], $photoColumnIndices);
                    $embeddedBarcode = $this->findRowImageForColumns($embeddedImages[$rowIndex] ?? [], $barcodeColumnIndices);
                    $resolvedFilePhoto = $embeddedPhoto === null ? $this->resolveImportPhotoPath($photoRef) : null;
                    $hasPhoto = $embeddedPhoto !== null || $resolvedFilePhoto !== null;
                    $photoSource = $embeddedPhoto !== null
                        ? 'embedded_excel'
                        : ($resolvedFilePhoto !== null ? 'server_file' : null);

                    $validRows[] = [
                        'row' => $rowIndex,
                        'action' => $actionType,
                        'student_number' => $studentNumber,
                        'full_name' => $fullName,
                        'email' => $email !== '' ? strtolower($email) : null,
                        'phone' => $this->nullableString($assoc['phone'] ?? null),
                        'department' => $this->nullableString($assoc['department'] ?? null),
                        'faculty_college' => $this->nullableString($assoc['faculty_college'] ?? null),
                        'program' => $this->nullableString($assoc['program'] ?? null),
                        'year_batch' => $this->nullableString($assoc['year_batch'] ?? null),
                        'academic_status_id' => $statusDef->id,
                        'academic_status' => $statusDef->code,
                        'academic_status_name' => $statusDef->name,
                        'barcode_value' => $barcodeValue !== '' ? $barcodeValue : null,
                        'has_barcode_image' => $embeddedBarcode !== null,
                        'photo_reference' => $photoRef,
                        'has_photo' => $hasPhoto,
                        'photo_source' => $photoSource,
                        'embedded_photo' => $embeddedPhoto,
                    ];
                }

                // Process primary worksheet only.
                break;
            }
        } finally {
            $reader->close();
        }

        if ($headerMap === null) {
            throw new \RuntimeException('The uploaded spreadsheet appears to be empty.');
        }

        return [
            'missing_columns' => [],
            'total_rows' => $totalDataRows,
            'valid_rows' => $validRows,
            'errors' => $errors,
            'summary' => [
                'total_rows' => $totalDataRows,
                'valid_rows' => count($validRows),
                'new_count' => $newCount,
                'update_count' => $updateCount,
                'reconcile_count' => $reconcileCount,
                'error_count' => count($errors),
            ],
        ];
    }

    private function createReader(string $extension): ReaderInterface
    {
        return match ($extension) {
            'xlsx' => new XlsxReader(),
            'csv', 'txt' => new CsvReader(),
            'ods' => new OdsReader(),
            default => throw new \RuntimeException("Unsupported file extension '.{$extension}'. Please upload .xlsx, .ods, or .csv."),
        };
    }

    private function mapHeaders(array $cells): array
    {
        $map = [];
        foreach ($cells as $index => $rawHeader) {
            $normalized = strtolower(trim(preg_replace('/[\s\-]+/', '_', $rawHeader) ?? ''));
            if (isset(self::HEADER_ALIASES[$normalized])) {
                $map[$index] = self::HEADER_ALIASES[$normalized];
            }
        }

        return $map;
    }

    private function extractRowFields(array $cells, array $headerMap): array
    {
        $fields = [];
        foreach ($headerMap as $index => $field) {
            $fields[$field] = $cells[$index] ?? '';
        }

        return $fields;
    }

    private function normalizeCellValue(mixed $value): string
    {
        if ($value instanceof \DateTimeInterface) {
            return $value->format('Y-m-d');
        }

        if ($value === null) {
            return '';
        }

        return trim((string) $value);
    }

    private function isEmptyRow(array $cells): bool
    {
        foreach ($cells as $cell) {
            if (trim((string) $cell) !== '') {
                return false;
            }
        }

        return true;
    }

    private function nullableString(?string $value): ?string
    {
        if ($value === null) {
            return null;
        }

        $trimmed = trim($value);

        return $trimmed === '' ? null : $trimmed;
    }

    private function resolveImportPhotoPath(?string $photoReference): ?string
    {
        if ($photoReference === null || $photoReference === '') {
            return null;
        }

        $cleanName = basename(str_replace('\\', '/', $photoReference));
        if ($cleanName === '' || str_contains($photoReference, '..')) {
            return null;
        }

        $candidate = 'import_photos/'.$cleanName;

        return Storage::disk('local')->exists($candidate) ? $candidate : null;
    }

    /**
     * @param  array<int, array{bytes: string, ext: string, mime: string}>  $rowImages
     * @param  array<int, int>  $targetColumns
     * @return array{bytes: string, ext: string, mime: string}|null
     */
    private function findRowImageForColumns(array $rowImages, array $targetColumns): ?array
    {
        foreach ($targetColumns as $colIndex) {
            if (isset($rowImages[$colIndex])) {
                return $rowImages[$colIndex];
            }
        }

        return null;
    }

    /**
     * @param  array<int, array<string, mixed>>  $validRows
     */
    private function stagePreviewPhotos(DataImport $dataImport, array $validRows, ?string $progressKey = null): void
    {
        $prefix = "imports/previews/{$dataImport->id}";
        Storage::disk('local')->deleteDirectory($prefix);

        $photoRows = array_values(array_filter(
            $validRows,
            fn (array $row): bool => ! empty($row['embedded_photo']['bytes'])
                || (($row['photo_source'] ?? null) === 'server_file' && ! empty($row['photo_reference']))
        ));
        $photoTotal = count($photoRows);
        $photoDone = 0;

        foreach ($photoRows as $row) {
            if (! empty($row['embedded_photo']['bytes'])) {
                $ext = $row['embedded_photo']['ext'] ?? 'jpg';
                Storage::disk('local')->put("{$prefix}/row_{$row['row']}.{$ext}", $row['embedded_photo']['bytes']);
            } elseif (($row['photo_source'] ?? null) === 'server_file' && ! empty($row['photo_reference'])) {
                $resolved = $this->resolveImportPhotoPath($row['photo_reference']);
                if ($resolved && Storage::disk('local')->exists($resolved)) {
                    $ext = strtolower(pathinfo($resolved, PATHINFO_EXTENSION)) ?: 'jpg';
                    Storage::disk('local')->put("{$prefix}/row_{$row['row']}.{$ext}", Storage::disk('local')->get($resolved));
                }
            }

            $photoDone++;
            if ($progressKey !== null && $this->shouldReportProgress($photoDone, $photoTotal)) {
                $pct = $photoTotal > 0 ? 80 + (int) round(($photoDone / $photoTotal) * 18) : 98;
                $this->reportProgress(
                    $progressKey,
                    'staging_photos',
                    $photoDone,
                    $photoTotal,
                    sprintf('Extracting photos… %s of %s', number_format($photoDone), number_format($photoTotal)),
                    'running',
                    $pct
                );
            }
        }
    }

    /**
     * @param  array<int, array<int, array{bytes: string, ext: string, mime: string}>>  $embeddedImages
     */
    private function countSpreadsheetDataRows(string $absolutePath, string $extension, array $embeddedImages): int
    {
        $reader = $this->createReader($extension);
        $reader->open($absolutePath);
        $headerSeen = false;
        $dataRows = 0;

        try {
            foreach ($reader->getSheetIterator() as $sheet) {
                $rowIndex = 0;
                foreach ($sheet->getRowIterator() as $row) {
                    $rowIndex++;
                    $cells = array_map(
                        fn ($cell) => $this->normalizeCellValue($cell->getValue()),
                        $row->getCells(),
                    );
                    if ($this->isEmptyRow($cells) && empty($embeddedImages[$rowIndex])) {
                        continue;
                    }
                    if (! $headerSeen) {
                        $headerSeen = true;

                        continue;
                    }
                    $dataRows++;
                }
                break;
            }
        } finally {
            $reader->close();
        }

        return $dataRows;
    }

    private function shouldReportProgress(int $processed, int $total): bool
    {
        if ($processed <= 1 || $processed >= $total) {
            return true;
        }

        $step = max(1, min(50, (int) ceil($total / 40)));

        return ($processed % $step) === 0;
    }

    private function reportProgress(
        ?string $progressKey,
        string $step,
        int $processed,
        int $total,
        string $message,
        string $status = 'running',
        ?int $percent = null,
    ): void {
        if (! $progressKey) {
            return;
        }

        $computedPercent = $percent ?? ($total > 0 ? (int) round(($processed / $total) * 100) : 0);
        Cache::put(
            self::progressCacheKey($progressKey),
            [
                'step' => $step,
                'status' => $status,
                'processed' => $processed,
                'total' => $total,
                'percent' => max(0, min(100, $computedPercent)),
                'message' => $message,
                'updated_at' => now()->toIso8601String(),
            ],
            now()->addMinutes(10)
        );
    }

    /**
     * @param  array<string, mixed>  $row
     */
    private function persistStudentPhotoForCommit(array $row, DataImport $dataImport, ?string $previousPhotoPath): ?string
    {
        if (! empty($row['embedded_photo']['bytes'])) {
            $ext = $row['embedded_photo']['ext'] ?? 'jpg';
            $storedPath = "photos/students/import_{$dataImport->id}_row_{$row['row']}_".uniqid('', true).".{$ext}";
            Storage::disk('local')->put($storedPath, $row['embedded_photo']['bytes']);

            if (
                $previousPhotoPath &&
                $previousPhotoPath !== $storedPath &&
                str_starts_with($previousPhotoPath, 'photos/students/') &&
                Storage::disk('local')->exists($previousPhotoPath)
            ) {
                Storage::disk('local')->delete($previousPhotoPath);
            }

            return $storedPath;
        }

        return $this->resolveImportPhotoPath($row['photo_reference'] ?? null);
    }

    public function resolvePreviewPhotoPath(DataImport $dataImport, int $row): ?string
    {
        foreach (['jpg', 'png', 'webp', 'gif'] as $ext) {
            $candidate = "imports/previews/{$dataImport->id}/row_{$row}.{$ext}";
            if (Storage::disk('local')->exists($candidate)) {
                return $candidate;
            }
        }

        return null;
    }

    /**
     * List all students created or updated by a given import batch.
     *
     * @return array<int, array<string, mixed>>
     */
    public function listStudentsForImport(DataImport $dataImport): array
    {
        $histories = StudentStatusHistory::query()
            ->where('data_import_id', $dataImport->id)
            ->orderBy('id')
            ->get();

        $actionByStudent = [];
        foreach ($histories as $history) {
            if (! isset($actionByStudent[$history->student_id])) {
                $actionByStudent[$history->student_id] = $history->previous_status === null ? 'created' : 'updated';
            }
        }

        $studentIds = array_keys($actionByStudent);
        if (empty($studentIds)) {
            return [];
        }

        return Student::query()
            ->whereIn('id', $studentIds)
            ->with('statusDefinition:id,code,name,allows_campus_entry')
            ->withCount(['computers', 'verifications'])
            ->orderBy('full_name')
            ->get()
            ->map(function (Student $student) use ($actionByStudent): array {
                $hasPhoto = (bool) ($student->photo_path && Storage::disk('local')->exists($student->photo_path));

                return [
                    'id' => $student->id,
                    'student_number' => $student->student_number,
                    'full_name' => $student->full_name,
                    'email' => $student->email,
                    'phone' => $student->phone,
                    'department' => $student->department,
                    'faculty_college' => $student->faculty_college,
                    'program' => $student->program,
                    'year_batch' => $student->year_batch,
                    'academic_status' => $student->academic_status,
                    'academic_status_name' => $student->statusDefinition?->name ?? $student->academic_status,
                    'has_photo' => $hasPhoto,
                    'photo_url' => $hasPhoto ? "/api/students/{$student->id}/photo" : null,
                    'computers_count' => $student->computers_count ?? 0,
                    'verifications_count' => $student->verifications_count ?? 0,
                    'import_action' => $actionByStudent[$student->id] ?? 'imported',
                ];
            })
            ->values()
            ->all();
    }

    /**
     * Delete an import batch record and staged files; optionally roll back unused students created by it.
     *
     * @return array{deleted_students_count: int, preserved_students_count: int}
     */
    public function deleteImportBatch(DataImport $dataImport, bool $deleteStudents, User $actor, Request $request): array
    {
        $deletedStudentsCount = 0;
        $preservedStudentsCount = 0;

        if ($deleteStudents) {
            $createdStudentIds = StudentStatusHistory::query()
                ->where('data_import_id', $dataImport->id)
                ->whereNull('previous_status')
                ->pluck('student_id')
                ->unique()
                ->all();

            $students = Student::whereIn('id', $createdStudentIds)->get();

            foreach ($students as $student) {
                $touchedByOtherHistory = StudentStatusHistory::query()
                    ->where('student_id', $student->id)
                    ->where(function ($q) use ($dataImport): void {
                        $q->whereNull('data_import_id')
                            ->orWhere('data_import_id', '!=', $dataImport->id);
                    })
                    ->exists();

                if ($touchedByOtherHistory) {
                    $preservedStudentsCount++;

                    continue;
                }

                $outcome = $this->deletionService->deleteIfUnused($student, $actor, $request);
                if ($outcome['deleted']) {
                    $deletedStudentsCount++;
                } else {
                    $preservedStudentsCount++;
                }
            }
        }

        if ($dataImport->file_path && Storage::disk('local')->exists($dataImport->file_path)) {
            Storage::disk('local')->delete($dataImport->file_path);
        }
        Storage::disk('local')->deleteDirectory("imports/previews/{$dataImport->id}");

        $snapshot = [
            'data_import_id' => $dataImport->id,
            'file_name' => $dataImport->file_name,
            'status' => $dataImport->status,
            'delete_students' => $deleteStudents,
            'deleted_students_count' => $deletedStudentsCount,
            'preserved_students_count' => $preservedStudentsCount,
        ];

        $dataImport->delete();

        AuditLogger::log(
            action: 'import.students_deleted',
            request: $request,
            userId: $actor->id,
            oldValues: $snapshot,
        );

        return [
            'deleted_students_count' => $deletedStudentsCount,
            'preserved_students_count' => $preservedStudentsCount,
        ];
    }
}
