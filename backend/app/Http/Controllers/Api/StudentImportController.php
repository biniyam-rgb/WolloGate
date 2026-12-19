<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\DataImport;
use App\Services\StudentImportService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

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

    public function preview(Request $request): JsonResponse
    {
        $request->validate([
            'file' => ['required', 'file', 'mimes:xlsx,csv,txt,ods', 'max:10240'],
        ]);

        $result = $this->importService->preview(
            $request->file('file'),
            $request->user(),
            $request,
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
        try {
            $result = $this->importService->confirm($dataImport, $request->user(), $request);
        } catch (\RuntimeException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }

        return response()->json([
            'message' => 'Student import completed successfully.',
            'import' => $this->formatImport($result['import']),
            'reconciled_count' => $result['reconciled_count'],
        ]);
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
