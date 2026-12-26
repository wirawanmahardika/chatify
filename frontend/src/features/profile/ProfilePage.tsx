import { useAuthSession } from '../../app/authQuery'
import { ProfileE2EECard } from './components/ProfileE2EECard'
import { ProfileIdentityCard } from './components/ProfileIdentityCard'
import { ProfileSecurityCards } from './components/ProfileSecurityCards'

export function ProfilePage() {
  const { data: session } = useAuthSession()
  const user = session?.user
  if (!user) return null

  return (
    <div className="h-full overflow-y-auto bg-base-200 p-4 sm:p-6 lg:p-8">
      <div className="mx-auto flex max-w-4xl flex-col gap-5 pb-10">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
            Profil & Keamanan Akun
          </h1>
          <p className="mt-1 text-sm text-base-content/60">
            Kelola identitas publik, cadangan enkripsi E2EE, dan perangkat yang terhubung.
          </p>
        </div>

        <ProfileIdentityCard key={user.id} user={user} />
        <ProfileE2EECard hasE2eeBackup={user.hasE2eeBackup} username={user.username} />
        <ProfileSecurityCards />
      </div>
    </div>
  )
}
