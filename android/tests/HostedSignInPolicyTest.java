import com.abdallataha.mishwar.LaunchPolicy;

public class HostedSignInPolicyTest {
  static void check(boolean value) {
    if (!value) throw new AssertionError();
  }

  public static void main(String[] args) {
    for (String url : new String[] {
      "https://vercel.com/sso-api",
      "https://vercel.com/sso-api?url=https%3A%2F%2Fmishwar-rider.vercel.app"
    }) check(LaunchPolicy.isHostedSignIn(url));
    for (String url : new String[] {
      null, "", "https://vercel.com/other", "https://wrong.example/sso-api",
      "http://vercel.com/sso-api", "https://vercel.com:443/sso-api",
      "https://example@vercel.com/sso-api", "https://vercel.com@example.test/sso-api",
      "https://vercel.com/%73so-api", "https://vercel.com/sso-api/extra",
      "https://vercel.com.evil.example/sso-api"
    }) check(!LaunchPolicy.isHostedSignIn(url));
    System.out.println("13 hosted sign-in policy checks passed");
  }
}
