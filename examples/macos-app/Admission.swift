import Foundation
import WebKit

// Install in the page world before any Flightdeck script. The existing Deck
// backend remains the authority for owner/custody admission; this additional
// native-view fence refuses mutations while the selected workspace is unverified.
func workspaceAdmissionScript(config: WorkspaceConfig) -> WKUserScript {
    let expected: [String: String] = ["owner": config.owner, "world": config.world,
        "adapterUrl": config.adapterUrl, "tokenFingerprint": config.tokenFingerprint, "version": config.version]
    let data = try! JSONSerialization.data(withJSONObject: expected, options: [.sortedKeys])
    let identity = String(data: data, encoding: .utf8)!
    let helper = String(data: try! JSONSerialization.data(withJSONObject: [config.body ?? ""]), encoding: .utf8)!
    let script = """
    (() => {
      const expected = \(identity), helper = \(helper)[0];
      let verifiedAt = 0;
      const original = window.fetch.bind(window);
      window.fetch = (input, options) => {
        const method = String(options?.method ?? input?.method ?? 'GET').toUpperCase();
        if (!['GET','HEAD','OPTIONS'].includes(method) && (!verifiedAt || Date.now() - verifiedAt > 15000))
          return Promise.reject(new Error('CraftMax workspace disconnected: retry after identity and stream verification; command not sent'));
        return original(input, options);
      };
      window.addEventListener('craftmax-workspace-observation', event => {
        const value = event.detail;
        if (value?.type === 'lost') { verifiedAt = 0; return; }
        if (value?.type !== 'health') return;
        const data = value.overview, state = data?.status;
        const match = Object.entries(expected).every(([key,value]) => data?.workspace?.[key] === value);
        const observed = data?.workspace?.observed;
        verifiedAt = match && observed?.world === expected.world && observed?.version === expected.version
          && typeof observed?.session === 'string' && observed.session.length > 0 && state?.connected === true && state?.runtime_ready === true && state?.mode === 'coglet'
          && data?.state?.data?.owner?.player === expected.owner && typeof state?.body === 'string'
          && (!helper || helper === state.body) ? Date.now() : 0;
      });
    })();
    """
    return WKUserScript(source: script, injectionTime: .atDocumentStart, forMainFrameOnly: true)
}

final class WorkspacePreflight: NSObject, URLSessionTaskDelegate {
    // Never follow an HTTP redirect into an unselected origin.
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }
    func verify(config: WorkspaceConfig, completion: @escaping (Bool) -> Void) {
        var request = URLRequest(url: config.origin.appendingPathComponent("api/overview"))
        request.timeoutInterval = 5; request.cachePolicy = .reloadIgnoringLocalCacheData
        let session = URLSession(configuration: .ephemeral, delegate: self, delegateQueue: nil)
        session.dataTask(with: request) { data, response, error in
            defer { session.finishTasksAndInvalidate() }
            let value = data.flatMap { try? JSONSerialization.jsonObject(with: $0) } as? [String: Any]
            let ok = error == nil && (response as? HTTPURLResponse)?.statusCode == 200 &&
                config.matches(value?["workspace"] as? [String: Any] ?? [:])
            DispatchQueue.main.async { completion(ok) }
        }.resume()
    }
}
