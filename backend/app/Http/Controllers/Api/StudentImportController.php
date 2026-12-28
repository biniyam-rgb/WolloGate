<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\DataImport;
use App\Services\StudentImportService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use Symfony\Component\HttpFoundation\StreamedResponse;

class StudentImportController extends Controller
{
    public function __construct(private readonly StudentImportService $importService) {}

    public function index(): JsonResponse
    {
        $imports = DataImport::query()
            ->with('uploader:id,name,username')
            ->orderByDesc('created_at')
            ->limit(50)
            ->get()
            ->map(fn (DataImport $import) => $this->formatImport($import));

        return response()->json(['imports' => $imports]);
    }

    public function template(): BinaryFileResponse
    {
        $path = $this->importService->generateSampleTemplateFile();

        return response()->download($path, 'wologate_student_import_template.xlsx');
    }

    public function progress(string $progressKey): JsonResponse
    {
        if (! preg_match('/^[a-zA-Z0-9_-]{8,64}$/', $progressKey)) {
            return response()->json(['message' => 'Invalid import progress key.'], 422);
        }

        $entry = Cache::get(StudentImportService::progressCacheKey($progressKey));
        if (! is_array($entry)) {
            return response()->json(['message' => 'Import progress not found.'], 404);
        }

        return response()->json(['progress' => $entry]);
    }

    public function preview(Request $request): JsonResponse
    {
        $request->validate([
            'file' => ['required', 'file', 'mimes:xlsx,csv,txt,ods', 'max:10240'],
            'progress_key' => ['nullable', 'string', 'regex:/^[a-zA-Z0-9_-]{8,64}$/'],
        ]);

        $result = $this->importService->preview(
            $request->file('file'),
            $request->user(),
            $request,
            $request->input('progress_key'),
        );

        $statusCode = ! empty($result['missing_columns']) || $result['import']->status === 'failed'
            ? 422
            : 200;

        return response()->json([
            'message' => $statusCode === 200
                ? 'Import file validated. Review the preview before confirming.'
                : ($result['errors'][0]['error'] ?? 'Import validation failed.'),
            'import' => $this->formatImport($result['import']),
            'missing_columns' => $result['missing_columns'],
            'summary' => $result['summary'],
            'preview_rows' => $result['preview_rows'],
            'errors' => $result['errors'],
        ], $statusCode);
    }

    public function confirm(Request $request, DataImport $dataImport): JsonResponse
    {
        $validated = $request->validate([
            'progress_key' => ['nullable', 'string', 'regex:/^[a-zA-Z0-9_-]{8,64}$/'],
        ]);

        try {
            $result = $this->importService->confirm(
                $dataImport,
                $request->user(),
                $request,
                $validated['progress_key'] ?? null,
            );
        } catch (\RuntimeException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }

        return response()->json([
            'message' => 'Student import completed successfully.',
            'import' => $this->formatImport($result['import']),
            'reconciled_count' => $result['reconciled_count'],
            'photos_imported_count' => $result['photos_imported_count'] ?? 0,
        ]);
    }

    public function previewPhoto(DataImport $dataImport, int $row): StreamedResponse|JsonResponse
    {
        $path = $this->importService->resolvePreviewPhotoPath($dataImport, $row);
        if (! $path || ! Storage::disk('local')->exists($path)) {
            return response()->json(['message' => 'Preview photo not available.'], 404);
        }

        return Storage::disk('local')->response($path);
    }

    public function show(DataImport $dataImport): JsonResponse
    {
        $dataImport->load('uploader:id,name,username');

        return response()->json([
            'import' => $this->formatImport($dataImport),
        ]);
    }

    public function errors(DataImport $dataImport): JsonResponse
    {
        return response()->json([
            'import_id' => $dataImport->id,
            'file_name' => $dataImport->file_name,
            'error_count' => $dataImport->error_count,
            'errors' => $dataImport->errors_summary ?? [],
        ]);
    }

    public function students(DataImport $dataImport): JsonResponse
    {
        $students = $this->importService->listStudentsForImport($dataImport);

        return response()->json([
            'import' => $this->formatImport($dataImport->load('uploader:id,name,username')),
            'students' => $students,
        ]);
    }

    public function destroy(Request $request, DataImport $dataImport): JsonResponse
    {
        $request->validate([
            'delete_students' => ['sometimes', 'in:0,1,true,false'],
        ]);

        $deleteStudents = filter_var($request->query('delete_students', false), FILTER_VALIDATE_BOOLEAN);
        if ($deleteStudents) {
            return response()->json([
                'message' => 'Imported student records cannot be deleted because official student data is managed by the main university system.',
            ], 403);
        }

        $result = $this->importService->deleteImportBatch($dataImport, false, $request->user(), $request);

        return response()->json([
            'message' => 'Import batch record deleted (existing student records preserved).',
            'deleted_students_count' => $result['deleted_students_count'],
            'preserved_students_count' => $result['preserved_students_count'],
        ]);
    }

    private function formatImport(DataImport $import): array
    {
        return [
            'id' => $import->id,
            'import_type' => $import->import_type,
            'file_name' => $import->file_name,
            'status' => $import->status,
            'total_rows' => $import->total_rows,
            'created_count' => $import->created_count,
            'updated_count' => $import->updated_count,
            'skipped_count' => $import->skipped_count,
            'error_count' => $import->error_count,
            'started_at' => $import->started_at?->toIso8601String(),
            'completed_at' => $import->completed_at?->toIso8601String(),
            'created_at' => $import->created_at?->toIso8601String(),
            'uploader' => $import->uploader ? [
                'id' => $import->uploader->id,
                'name' => $import->uploader->name,
                'username' => $import->uploader->username,
            ] : null,
        ];
    }
}
