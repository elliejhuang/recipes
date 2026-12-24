import Foundation
import HealthKit

/// Reads weight and recent activity from Apple Health for About me. It only ever
/// reads: nothing is written to Health, and nothing is kept here. The page works
/// out what the numbers mean (src/lib/plan/health.ts).
final class HealthReader {
    private let store = HKHealthStore()
    /// How far back "recent activity" looks.
    private let days = 28

    /// Asks for permission the first time, then calls back on the main queue with
    /// the numbers, or with a short reason the page knows how to explain.
    func read(_ done: @escaping ([String: Any]) -> Void) {
        guard HKHealthStore.isHealthDataAvailable() else { return done(["error": "unavailable"]) }
        let types: Set<HKObjectType> = [
            HKQuantityType(.bodyMass), HKQuantityType(.appleExerciseTime), HKQuantityType(.stepCount), HKObjectType.workoutType(),
        ]
        Task {
            var result: [String: Any]
            do {
                try await store.requestAuthorization(toShare: [], read: types)
                result = ["data": try await collect()]
            } catch let error as HKError where error.code == .errorDatabaseInaccessible {
                result = ["error": "locked"]
            } catch {
                // Usually an install signed without Health access.
                result = ["error": "not-allowed"]
            }
            let reply = result
            await MainActor.run { done(reply) }
        }
    }

    private func collect() async throws -> [String: Any] {
        let end = Date()
        let start = Calendar.current.date(byAdding: .day, value: -days, to: end) ?? end
        let recent = HKQuery.predicateForSamples(withStart: start, end: end, options: .strictStartDate)
        var data: [String: Any] = ["days": days]

        // The newest weigh-in, however old.
        let weights = HKSampleQueryDescriptor(
            predicates: [.quantitySample(type: HKQuantityType(.bodyMass))],
            sortDescriptors: [SortDescriptor(\.endDate, order: .reverse)],
            limit: 1
        )
        if let latest = try await weights.result(for: store).first {
            data["weightLb"] = latest.quantity.doubleValue(for: .pound())
            data["weightAt"] = latest.endDate.timeIntervalSince1970 * 1000
        }

        // Totals from Health's own statistics, which don't count a phone and a watch twice.
        data["exerciseMinutes"] = try await total(.appleExerciseTime, unit: .minute(), recent)
        data["steps"] = try await total(.stepCount, unit: .count(), recent)

        // Garmin and others save workouts but not always exercise minutes.
        let workouts = HKSampleQueryDescriptor(
            predicates: [.workout(recent)],
            sortDescriptors: [SortDescriptor(\.startDate)]
        )
        data["workouts"] = try await workouts.result(for: store).map { workout in
            [workout.startDate.timeIntervalSince1970 * 1000, workout.endDate.timeIntervalSince1970 * 1000]
        }
        return data
    }

    private func total(_ id: HKQuantityTypeIdentifier, unit: HKUnit, _ predicate: NSPredicate) async throws -> Double {
        let query = HKStatisticsQueryDescriptor(
            predicate: .quantitySample(type: HKQuantityType(id), predicate: predicate),
            options: .cumulativeSum
        )
        do {
            return try await query.result(for: store)?.sumQuantity()?.doubleValue(for: unit) ?? 0
        } catch let error as HKError where error.code == .errorNoData {
            return 0
        }
    }
}
